import type { AttendanceStatus as Row } from '@prisma/client';
import { missingMeanings, type AttendanceStatus, type StatusFor, type StatusMeaning } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { audit } from '../../services/audit';
import { badRequest, forbidden, inUse, notFound } from '../../utils/errors';
import { lockRules, placesOf } from '../rules/rules.service';

/**
 * Attendance statuses of the company: what a timekeeper picks for a day. Each has one fixed meaning; payroll reads only the meaning.
 * See: whoever sees attendance, payroll or the rules. Change: "Change HR rules" at every site, as they count everywhere.
 * A status in use cannot be deleted, only switched off.
 */
export interface StatusInput { code: string; name: string; nameUr?: string | null; meaning: StatusMeaning; category: StatusFor; isActive: boolean; sort?: number }

const show = (r: Row): AttendanceStatus => ({ id: r.id, code: r.code, name: r.name, nameUr: r.nameUr, meaning: r.meaning as StatusMeaning, category: r.category as StatusFor, isActive: r.isActive, sort: r.sort });
const all = (tx: Tx) => tx.attendanceStatus.findMany({ orderBy: [{ sort: 'asc' }, { name: 'asc' }] });

export async function listStatuses(tx: Tx, ctx: AuthCtx) {
  const v = await placesOf(tx, ctx, ['payroll', 'attendance']);
  return { mayChange: v.company.mayChange, rows: (await all(tx)).map(show) };
}

async function open(tx: Tx, ctx: AuthCtx, id?: string) {
  await lockRules(tx, ctx);
  const v = await placesOf(tx, ctx, ['payroll', 'attendance']);
  if (!v.company.mayChange) throw forbidden('Attendance statuses count everywhere, so changing them needs the right Change HR rules at every site.');
  const row = id ? await tx.attendanceStatus.findUnique({ where: { id } }) : null;
  if (id && !row) throw notFound('Status');
  return row;
}

async function check(tx: Tx, i: StatusInput, id?: string) {
  const others = (await all(tx)).filter((r) => r.id !== id);
  if (others.some((r) => r.code === i.code)) throw badRequest(`The mark ${i.code} is already used.`);
  if (others.some((r) => r.name.toLowerCase() === i.name.toLowerCase())) throw badRequest(`There is already a status called "${i.name}".`);
}
/** Every kind of day must stay possible to enter, for labor and for staff. */
async function covered(tx: Tx) {
  const [gap] = missingMeanings((await all(tx)).map(show));
  if (gap) throw badRequest(`No status for "${gap.label}" would be left for ${gap.category}. Add another one first.`);
}

const data = (i: StatusInput) => ({ code: i.code, name: i.name, nameUr: i.nameUr || null, category: i.category, isActive: i.isActive });

export async function addStatus(tx: Tx, ctx: AuthCtx, i: StatusInput) {
  await open(tx, ctx);
  await check(tx, i);
  const last = (await all(tx)).at(-1);
  const row = show(await tx.attendanceStatus.create({ data: { ...data(i), tenantId: ctx.tenantId!, meaning: i.meaning, sort: i.sort ?? (last ? last.sort + 1 : 0) } }));
  await audit(tx, ctx, { action: 'create', entity: 'attendance_status', recordId: row.id, after: row });
  return row;
}

export async function changeStatus(tx: Tx, ctx: AuthCtx, id: string, i: StatusInput) {
  const before = (await open(tx, ctx, id))!;
  if (i.meaning !== before.meaning) throw badRequest('The meaning of a status cannot change, because earlier days would be paid differently. Switch this one off and add a new one.');
  await check(tx, i, id);
  const row = show(await tx.attendanceStatus.update({ where: { id }, data: { ...data(i), sort: i.sort ?? before.sort } }));
  await covered(tx);
  await audit(tx, ctx, { action: 'update', entity: 'attendance_status', recordId: id, before: show(before), after: row });
  return row;
}

export async function removeStatus(tx: Tx, ctx: AuthCtx, id: string) {
  const before = (await open(tx, ctx, id))!;
  if (await tx.attendanceEntry.count({ where: { statusId: id } }) || await tx.attendanceCorrection.count({ where: { OR: [{ oldStatusId: id }, { newStatusId: id }] } })) throw inUse(`"${before.name}" is used on the attendance register, so it cannot be deleted. Switch it off instead.`);
  await tx.attendanceStatus.delete({ where: { id } });
  await covered(tx);
  await audit(tx, ctx, { action: 'delete', entity: 'attendance_status', recordId: id, before: show(before) });
}
