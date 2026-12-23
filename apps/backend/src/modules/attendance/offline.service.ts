import type { Prisma } from '@prisma/client';
import { addDays, type DroppedWhy, type LineValues, type OfflinePack, type PhoneSend, type Sheet, type SendResult } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan } from '../../services/access';
import { audit } from '../../services/audit';
import { AppError } from '../../utils/errors';
import { context, toDate } from '../employees/employees.service';
import { askCorrection } from './corrections.service';
import { checkMark, CLOSED, enters, getSheet, lockSheet, open, saveSheet, type EntryInput, type SheetKey } from './register.service';

/**
 * Attendance without internet.
 *  - The phone keeps the sheets it may still enter (`offlinePack`): which days follows the company setting `offlineDays`. Wages are left out.
 *  - Marks made without internet go to the server as one send per sheet (`receiveSend`). The phone makes the send's id and sends it until it
 *    gets an answer; the same id again gets the same answer, so nothing is entered twice.
 *  - Everything is checked again when it arrives: rights, the site, who worked there that day, the rules.
 *  - Each line carries what the phone had for it (`was`). If the line is still so, the phone's marks are entered. If somebody else changed it
 *    meanwhile, the company setting `offlineClash` decides: a correction request (the default), the phone's marks, or the other change.
 *  - A sheet that is locked by then: every changed line becomes a correction request.
 */

const DAYS_BACK = 31;
const KEEP_SENDS_DAYS = 30;

export async function offlinePack(tx: Tx, ctx: AuthCtx): Promise<OfflinePack> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'attendance', 'edit');
  // Business rule offlineMode: only 'full' keeps days on the phone. Marks that already wait on a phone are still taken (sendFromPhone).
  if (String(c.settings.offlineMode ?? 'full') !== 'full') throw new AppError(409, 'offline_off', 'This company does not keep attendance on phones for days without internet.');
  const how = String(c.settings.offlineDays ?? 'open');
  const sites = (await tx.site.findMany({ where: { isActive: true }, include: { project: true }, orderBy: [{ kind: 'desc' }, { code: 'asc' }] })).filter((s) => enters(c, s.id));
  const sheets: Sheet[] = [];
  const last = how === 'today' ? 0 : how === 'week' ? 6 : DAYS_BACK;
  let open = sites.flatMap((s) => (['labor', 'staff'] as const).map((category) => ({ siteId: s.id, category })));
  for (let back = 0; back <= last && open.length; back += 1) {
    const date = addDays(c.today, -back), still: typeof open = [];
    for (const k of open) {
      const s = await getSheet(tx, ctx, { ...k, date });
      // The time to submit only runs out for earlier days, so a sheet whose time is over means the days before it are over too.
      if (how === 'open' && s.pastDeadline && !s.reopened && s.state !== 'draft') continue;
      still.push(k);
      if (s.closed === 'nobody' || s.closed === 'view' || s.closed === 'siteOff' || s.closed === 'late') continue;
      sheets.push({ ...s, showWage: false, people: s.people.map(({ wage: _wage, ...p }) => p) });
    }
    open = still;
  }
  return {
    madeAt: new Date().toISOString(), today: c.today, timezone: String(c.settings.timezone), userId: ctx.userId!, afterSignIn: String(c.settings.offlineSignIn ?? 'yes') !== 'no',
    sites: sites.map((s) => ({ id: s.id, code: s.code, name: s.name, project: s.project && { id: s.project.id, name: s.project.name }, isActive: s.isActive, mayEnter: true })),
    sheets,
  };
}

const sameLine = (a: LineValues | null, b: LineValues | null) =>
  a === b || (!!a && !!b && a.statusId === b.statusId && a.hours === b.hours && a.overtime === b.overtime && (a.remarks ?? null) === (b.remarks ?? null));

/** Takes in one send from a phone. Returns what came of it, and the sheet as it is now. */
export async function receiveSend(tx: Tx, ctx: AuthCtx, s: PhoneSend): Promise<{ result: SendResult; sheet: Sheet; again: boolean }> {
  const k: SheetKey = { siteId: s.siteId, date: s.date, category: s.category };
  await lockSheet(tx, ctx, k);
  const before = await tx.offlineSend.findUnique({ where: { tenantId_id: { tenantId: ctx.tenantId!, id: s.id } } });
  if (before) {
    if (before.userId !== ctx.userId) throw new AppError(409, 'not_yours', 'These marks were sent by someone else.');
    return { result: before.result as unknown as SendResult, sheet: await getSheet(tx, ctx, k), again: true };
  }

  const o = await open(tx, ctx, k);
  if (o.closed && o.closed !== 'frozen') {
    throw new AppError(o.closed === 'view' ? 403 : 400, 'sheet_closed', CLOSED[o.closed], { reason: o.closed });
  }
  const how = String(o.c.settings.offlineClash ?? 'correction');
  const statuses = new Map((await tx.attendanceStatus.findMany()).map((x) => [x.id, x]));
  const apply: EntryInput[] = [], ask: { line: number; employeeId: string; name: string; e: PhoneSend['entries'][number]; why: string }[] = [];
  const dropped: SendResult['dropped'] = [];
  const drop = (line: number, name: string, why: DroppedWhy, message?: string) => dropped.push({ line, name, why, ...(message ? { message } : {}) });
  let same = 0;

  for (const [line, e] of s.entries.entries()) {
    const p = o.people.find((x) => x.id === e.employeeId);
    // Somebody who did not work here that day: nothing about them is said, not even who.
    if (!p) { drop(line, '', 'notHere'); continue; }
    const now = p.entry ? { statusId: p.entry.statusId, hours: p.entry.hours, overtime: p.entry.overtime, remarks: p.entry.remarks } : null;
    let wanted: LineValues | null = null;
    if (e.statusId) {
      try { wanted = checkMark(o, p, statuses, e, now?.statusId); } catch (err) { drop(line, p.name, 'wrong', (err as Error).message); continue; }
    }
    if (sameLine(now, wanted)) { same += 1; continue; }
    if (p.leave?.fixed) { drop(line, p.name, 'leave'); continue; }
    const untouched = !now || sameLine(now, e.was);
    if (o.frozen) {
      if (!wanted || o.correct === 'no') drop(line, p.name, 'locked');
      else ask.push({ line, employeeId: p.id, name: p.name, e, why: 'Entered on a phone without internet; the sheet was locked when it arrived.' });
    } else if (untouched || how === 'latest') apply.push({ employeeId: p.id, statusId: e.statusId, ...(wanted ? { hours: wanted.hours, overtime: wanted.overtime, remarks: wanted.remarks } : {}) });
    else if (how === 'correction' && wanted) ask.push({ line, employeeId: p.id, name: p.name, e, why: 'Entered on a phone without internet; someone else had changed this line meanwhile.' });
    else drop(line, p.name, 'clash');
  }

  // Submitting needs everybody marked, also those the phone did not have.
  const marked = new Set([...o.people.filter((p) => p.entry).map((p) => p.id), ...apply.filter((a) => a.statusId).map((a) => a.employeeId)]);
  for (const a of apply) if (!a.statusId) marked.delete(a.employeeId);
  const missing = o.people.filter((p) => !marked.has(p.id)).length;
  const submit = s.submit && !o.frozen && !missing;
  let sheet: Sheet | null = null;
  if (!o.frozen && (apply.length || (submit && o.day?.status !== 'submitted'))) {
    sheet = await saveSheet(tx, ctx, { ...k, version: o.day?.version ?? 0, submit, entries: apply });
  }

  const corrections: SendResult['corrections'] = [];
  for (const a of ask) {
    try {
      await askCorrection(tx, ctx, { ...k, employeeId: a.employeeId, statusId: a.e.statusId!, hours: a.e.hours, overtime: a.e.overtime, remarks: a.e.remarks, reason: a.why, fromPhone: true });
      corrections.push({ line: a.line, name: a.name });
    } catch (err) {
      if (err instanceof AppError && err.code === 'in_use') drop(a.line, a.name, 'waits'); else throw err;
    }
  }

  sheet = await getSheet(tx, ctx, k);
  const result: SendResult = {
    saved: apply.length + same, corrections, dropped, submitted: sheet.state === 'submitted' || sheet.state === 'frozen',
    ...(s.submit && missing && !o.frozen ? { notSubmitted: missing } : {}), ...(sheet.late ? { late: true } : {}), receivedAt: new Date().toISOString(),
  };
  await tx.offlineSend.create({ data: {
    tenantId: ctx.tenantId!, id: s.id, userId: ctx.userId!, siteId: k.siteId, date: toDate(k.date), category: k.category,
    madeAt: new Date(s.madeAt), result: result as unknown as Prisma.InputJsonValue,
  } });
  if (corrections.length || dropped.length) {
    await audit(tx, ctx, {
      action: 'offline', entity: 'attendance', recordId: sheet.id ?? undefined, siteId: k.siteId,
      after: { site: o.site.name, date: k.date, category: k.category, madeAt: s.madeAt, saved: result.saved, corrections: corrections.map((x) => x.name), dropped: dropped.map((x) => `${x.name || 'not on the sheet'}: ${x.why}`) },
    });
  }
  return { result, sheet, again: false };
}

/** Sends older than a month are not sent again by any phone. */
export async function forgetOldSends(tx: Tx, tenantId: string) {
  return (await tx.offlineSend.deleteMany({ where: { tenantId, receivedAt: { lt: new Date(Date.now() - KEEP_SENDS_DAYS * 86_400_000) } } })).count;
}

