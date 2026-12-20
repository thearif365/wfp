import { addDays, todayIn, type EmployeeCategory, type NotificationData } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { approversAt, keepersAt, members, notify, settle } from '../../services/notify';
import { getSettings } from '../../services/settings';
import { findPending } from './history.service';
import type { SheetKey } from './register.service';

/**
 * What attendance tells people (packages/shared/src/notifications.ts has the kinds and words). Called inside the change, so a
 * notice is made only when the change is saved. The company's rules notifySubmitted and notifyOverdue say who hears what.
 */
export const sheetLink = (k: SheetKey) => `/attendance/daily?${new URLSearchParams({ site: k.siteId, date: k.date, category: k.category })}`;
export const overdueKey = (k: SheetKey) => `attendance.overdue ${k.siteId} ${k.date} ${k.category}`;
const about = (k: SheetKey, site: string): NotificationData => ({ site, date: k.date, category: k.category });

/** A sheet was submitted for the first time. */
export async function sheetSubmitted(tx: Tx, ctx: AuthCtx, k: SheetKey, site: string, s: { late: boolean; waiting: boolean; how: unknown }) {
  await settle(tx, overdueKey(k));
  const how = String(s.how ?? 'hr');
  if (how === 'none' || (how === 'hr' && !s.late && !s.waiting)) return;
  const all = await members(tx, ctx.tenantId!);
  await notify(tx, ctx.tenantId!, approversAt(all, k.siteId), { kind: 'attendance.submitted', siteId: k.siteId, link: sheetLink(k), data: { ...about(k, site), by: ctx.name, late: s.late, waiting: s.waiting } }, ctx.userId);
}

/** HR accepted a sheet that waited: the one who submitted it hears. */
export async function sheetAccepted(tx: Tx, ctx: AuthCtx, k: SheetKey, site: string, submittedById: string | null) {
  if (!submittedById) return;
  const all = await members(tx, ctx.tenantId!);
  await notify(tx, ctx.tenantId!, all.filter((m) => m.id === submittedById), { kind: 'attendance.accepted', siteId: k.siteId, link: sheetLink(k), data: { ...about(k, site), by: ctx.name } }, ctx.userId);
}

/** HR opened a day again: whoever submitted it, and the site's timekeepers. */
export async function sheetReopened(tx: Tx, ctx: AuthCtx, k: SheetKey, site: string, submittedById: string | null, reason: string, today: string) {
  const all = await members(tx, ctx.tenantId!);
  const to = [...all.filter((m) => m.id === submittedById), ...await keepersAt(tx, all, k.siteId, today)];
  await notify(tx, ctx.tenantId!, to, { kind: 'attendance.reopened', siteId: k.siteId, link: sheetLink(k), data: { ...about(k, site), by: ctx.name, reason } }, ctx.userId);
}

interface Asked { id: string; siteId: string; date: string; category: EmployeeCategory; site: string; employee: { number: string; name: string }; requestedById: string }
export const correctionsLink = (t: Asked, status: string) => `/attendance/corrections?${new URLSearchParams({ status, q: t.employee.number })}`;

/** A correction waits: the people who may approve it at that site. */
export async function correctionAsked(tx: Tx, ctx: AuthCtx, t: Asked) {
  const all = await members(tx, ctx.tenantId!);
  await notify(tx, ctx.tenantId!, approversAt(all, t.siteId), { kind: 'correction.asked', siteId: t.siteId, link: correctionsLink(t, 'pending'), data: { ...about(t, t.site), employee: t.employee.name, by: ctx.name } }, ctx.userId);
}

/** A correction was approved or refused: the one who asked hears. */
export async function correctionDecided(tx: Tx, ctx: AuthCtx, t: Asked, approved: boolean, note: string | null) {
  const all = await members(tx, ctx.tenantId!);
  await notify(tx, ctx.tenantId!, all.filter((m) => m.id === t.requestedById), {
    kind: 'correction.decided', siteId: t.siteId, link: correctionsLink(t, approved ? 'approved' : 'refused'), data: { ...about(t, t.site), employee: t.employee.name, by: ctx.name, approved, note },
  }, ctx.userId);
}

/** How many days back the check for overdue sheets looks: older ones are on Pending Submissions, not news any more. */
export const OVERDUE_DAYS = 7;
/**
 * Overdue sheets of the last days, once per sheet and person. Run by the scheduler inside the company, with no signed-in person.
 * Returns the number of notifications made.
 */
export async function sweepOverdue(tx: Tx, tenantId: string): Promise<number> {
  const settings = await getSettings(tx, tenantId), how = String(settings.notifyOverdue ?? 'both');
  if (how === 'none') return 0;
  const timezone = String(settings.timezone), today = todayIn(timezone);
  const all = await members(tx, tenantId);
  const sites = [...new Set(all.flatMap((m) => m.access.sites.map((s) => s.id)))];
  const rows = (await findPending(tx, { siteIds: sites, from: addDays(today, 1 - OVERDUE_DAYS), to: today, today, timezone, phone: () => false }))
    .filter((r) => r.due === 'overdue' && r.state !== 'people');
  let made = 0;
  for (const r of rows) {
    const k: SheetKey = { siteId: r.site.id, date: r.date, category: r.category };
    const to = [...(how === 'hr' ? [] : await keepersAt(tx, all, k.siteId, today)), ...(how === 'keeper' ? [] : approversAt(all, k.siteId))];
    made += await notify(tx, tenantId, to, { kind: 'attendance.overdue', siteId: k.siteId, link: sheetLink(k), key: overdueKey(k), data: { ...about(k, r.site.name), deadline: r.deadline } });
  }
  return made;
}
