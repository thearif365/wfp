import { Prisma, type Employee, type Site, type Transfer } from '@prisma/client';
import { addDays, can, hasRight, needsApproval, ruleFor, type AccessInfo, type DatedRule, type EmployeeCategory, type TransferStatus } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan } from '../../services/access';
import { audit } from '../../services/audit';
import { loadRules } from '../../services/rules';
import { nextDocNumber } from '../../services/sequence';
import { badRequest, forbidden, inUse, notFound } from '../../utils/errors';
import { keepAttendance } from '../attendance/register.service';
import { checkDate, context, employeeFor, iso, openSite, toDate, type Context } from './employees.service';

/**
 * Site transfers. Approving one closes the person's assignment the day before and opens the next: earlier days are never touched,
 * so attendance and wages of those days stay with the site they were worked at.
 *  - Asking needs "Change" in Employees at the person's site, and "Add" at the new one.
 *  - Approving needs "Approve transfers" at BOTH sites. Whether approval is needed, and whether it may be your own request, are
 *    rules with dates (transfer.approval, own.transfer), read for today: the day somebody asks or decides.
 *  - People at the old site see every request; people at the new site see it once it is approved. A site they may not see is
 *    "Another site", also inside the number.
 */
const PAGE_SIZE = 50;
const WITH = { employee: true, fromSite: true, toSite: true } as const;
type Full = Transfer & { employee: Employee; fromSite: Site; toSite: Site };

const sees = (a: AccessInfo, siteId: string) => can(a, 'employees', 'view', siteId);
const mayApproveAt = (a: AccessInfo, t: { fromSiteId: string; toSiteId: string }) => [t.fromSiteId, t.toSiteId].every((s) => sees(a, s) && hasRight(a, 'transfer.approve', s));
interface View extends Context { rules: DatedRule[] }
const look = async (tx: Tx, ctx: AuthCtx): Promise<View> => ({ ...await context(tx, ctx), rules: await loadRules(tx, ['transfer.approval', 'own.transfer']) });
const rule = (c: View, key: string, category: string) => ruleFor(c.rules, key, { category: category as EmployeeCategory }, c.today).value;
const approvalRule = (c: View, category: string) => String(rule(c, 'transfer.approval', category).how);
const ownAllowed = (c: View, category: string) => rule(c, 'own.transfer', category).yes === true;

/** The two rules as they count today, for the form that asks for a move. */
export async function transferRules(tx: Tx, ctx: AuthCtx) {
  const c = await look(tx, ctx);
  assertCan(c.access, 'employees', 'view');
  const one = (category: EmployeeCategory) => ({ approval: approvalRule(c, category), own: ownAllowed(c, category) });
  return { labor: one('labor'), staff: one('staff') };
}

function row(t: Full, c: View, ctx: AuthCtx) {
  const a = c.access, start = iso(t.startDate);
  const from = sees(a, t.fromSiteId), to = sees(a, t.toSiteId);
  const moved = t.status === 'approved' && start <= c.today;
  return {
    id: t.id, number: from ? t.number : null, status: t.status as TransferStatus, moved, startDate: start, reason: t.reason,
    employee: { id: t.employeeId, number: t.employee.number, name: t.employee.name, category: t.employee.category },
    from: from ? t.fromSite.name : 'Another site', to: to ? t.toSite.name : 'Another site',
    requestedBy: t.requestedBy, requestedAt: t.requestedAt.toISOString(), decidedBy: t.decidedBy, decidedAt: t.decidedAt?.toISOString() ?? null, note: t.note,
    /** Asked for and approved by the same person. */
    own: !!t.decidedById && t.decidedById === t.requestedById && t.status === 'approved',
    mayDecide: t.status === 'pending' && mayApproveAt(a, t),
    /** The rule wants somebody else to approve it. */
    needsOther: t.status === 'pending' && t.requestedById === ctx.userId && !ownAllowed(c, t.employee.category),
    mayCancel: t.status === 'pending' ? can(a, 'employees', 'change', t.fromSiteId)
      : t.status === 'approved' && mayApproveAt(a, t) && (!moved || [t.fromSiteId, t.toSiteId].every((s) => hasRight(a, 'entry.backdate', s))),
  };
}

export interface TransferQuery { status?: TransferStatus | 'all'; siteId?: string; q?: string; page?: number; pageSize?: number }

export async function listTransfers(tx: Tx, ctx: AuthCtx, q: TransferQuery) {
  const c = await look(tx, ctx);
  assertCan(c.access, 'employees', 'view');
  const ids = c.access.sites.filter((s) => sees(c.access, s.id)).map((s) => s.id);
  const page = Math.max(1, q.page ?? 1), pageSize = q.pageSize ?? PAGE_SIZE;
  const where: Prisma.TransferWhereInput = { AND: [
    { OR: [{ fromSiteId: { in: ids } }, { toSiteId: { in: ids }, status: 'approved' }] },
    // A site they may not see finds nothing, rather than telling them somebody moved there.
    ...(q.siteId ? [ids.includes(q.siteId) ? { OR: [{ fromSiteId: q.siteId }, { toSiteId: q.siteId }] } : { id: { in: [] } }] : []),
    ...(q.status && q.status !== 'all' ? [{ status: q.status }] : []),
    ...(q.q ? [{ OR: [
      { employee: { name: { contains: q.q, mode: 'insensitive' as const } } }, { employee: { number: { contains: q.q, mode: 'insensitive' as const } } },
      { number: { contains: q.q, mode: 'insensitive' as const }, fromSiteId: { in: ids } },
    ] }] : []),
  ] };
  const total = await tx.transfer.count({ where });
  const rows = await tx.transfer.findMany({ where, include: WITH, orderBy: [{ requestedAt: 'desc' }, { number: 'desc' }], skip: (page - 1) * pageSize, take: pageSize });
  return { page, pageSize, total, rows: rows.map((t) => row(t, c, ctx)) };
}

const forLog = (t: Full) => ({
  transfer: t.number, employee: t.employee.number, name: t.employee.name, fromSite: t.fromSite.name, toSite: t.toSite.name,
  fromSiteId: t.fromSiteId, toSiteId: t.toSiteId, startDate: iso(t.startDate), reason: t.reason, status: t.status,
});

/** Checks a move against what is true now, and returns the assignment it would close. Used when asking and again when approving. */
async function checkMove(tx: Tx, c: Context, e: Employee, t: { fromSiteId?: string; toSiteId: string; startDate: string }) {
  // One change at a time per person: two moves saved together must not both use the same assignment.
  await tx.$queryRaw`SELECT id FROM employees WHERE id = ${e.id}::uuid FOR UPDATE`;
  const now = await tx.employee.findUniqueOrThrow({ where: { id: e.id }, include: { assignments: { include: { site: true } } } });
  const open = now.assignments.find((a) => !a.toDate);
  if (now.leavingDate || !open) throw badRequest(`${e.name} has a last day of work, so they cannot be moved.`);
  if (iso(open.fromDate) > c.today && now.assignments.length > 1) {
    throw badRequest(`${e.name} already moves to ${sees(c.access, open.siteId) ? open.site.name : 'another site'} on a later date. Cancel that transfer first.`);
  }
  if (t.fromSiteId && open.siteId !== t.fromSiteId) throw badRequest(`${e.name} is not at that site any more. Cancel this request and make a new one.`);
  if (open.siteId === t.toSiteId) throw badRequest(`${e.name} is already at ${open.site.name}.`);
  if (t.startDate <= iso(open.fromDate)) throw badRequest(`${e.name} started at the present site on ${iso(open.fromDate)}. Pick a later date for the move.`);
  return open;
}

function needBackdate(c: Context, date: string, sites: string[], first = '') {
  if (date < c.today && !sites.every((s) => hasRight(c.access, 'entry.backdate', s))) throw forbidden(`${first}Only people with Back-dating can change a move that starts before today.`);
}

/** Refused when attendance is already entered at the old site from the start date on. */
async function move(tx: Tx, ctx: AuthCtx, c: Context, open: { id: string }, t: { employeeId: string; name: string; toSiteId: string; startDate: string }) {
  await tx.assignment.update({ where: { id: open.id }, data: { toDate: toDate(addDays(t.startDate, -1)) } });
  await tx.assignment.create({ data: { tenantId: ctx.tenantId!, employeeId: t.employeeId, siteId: t.toSiteId, fromDate: toDate(t.startDate) } });
  await keepAttendance(tx, t.employeeId, t.name, String(c.settings.dateFormat));
}

export interface NewTransfers { employeeIds: string[]; toSiteId: string; startDate: string; reason: string; approve?: boolean }

/** One request per person, all saved or none. */
export async function createTransfers(tx: Tx, ctx: AuthCtx, i: NewTransfers) {
  const c = await look(tx, ctx);
  assertCan(c.access, 'employees', 'change');
  checkDate(i.startDate, 'the move');
  if (!can(c.access, 'employees', 'edit', i.toSiteId)) throw badRequest('Pick a site from the list.'); // also for a site they cannot see
  await openSite(tx, i.toSiteId);
  const toSite = await tx.site.findUniqueOrThrow({ where: { id: i.toSiteId } });
  const ids: string[] = [];
  for (const id of [...new Set(i.employeeIds)].sort()) {
    const { e } = await employeeFor(tx, ctx, id, 'change');
    const waiting = await tx.transfer.findFirst({ where: { employeeId: id, status: 'pending' } });
    if (waiting) throw inUse(`${e.name} already has a transfer waiting for approval (${waiting.number}).`);
    const open = await checkMove(tx, c, e, i);
    needBackdate(c, i.startDate, [open.siteId, i.toSiteId]);
    const ask = needsApproval(approvalRule(c, e.category), open.site, toSite);
    if (ask && i.approve) {
      if (!mayApproveAt(c.access, { fromSiteId: open.siteId, toSiteId: i.toSiteId })) throw forbidden('You cannot approve transfers between these sites. Send it for approval instead.');
      if (!ownAllowed(c, e.category)) throw forbidden('Someone else must approve your request. Send it for approval instead.');
    }
    const approved = !ask || !!i.approve;
    const t = await tx.transfer.create({ data: {
      tenantId: ctx.tenantId!, number: await nextDocNumber(tx, ctx.tenantId!, 'TR', open.siteId, c.today), employeeId: id,
      fromSiteId: open.siteId, toSiteId: i.toSiteId, startDate: toDate(i.startDate), reason: i.reason,
      status: approved ? 'approved' : 'pending', requestedBy: ctx.name, requestedById: ctx.userId,
      ...(ask && approved ? { decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: new Date() } : {}),
    }, include: WITH });
    if (approved) await move(tx, ctx, c, open, { employeeId: id, name: e.name, toSiteId: i.toSiteId, startDate: i.startDate });
    await audit(tx, ctx, {
      action: approved ? 'approve' : 'create', entity: 'transfer', recordId: id, siteId: open.siteId,
      after: { ...forLog(t), ...(ask ? {} : { approval: 'not needed' }), ...(ask && approved ? { ownRequest: true } : {}) },
    });
    ids.push(t.id);
  }
  return (await tx.transfer.findMany({ where: { id: { in: ids } }, include: WITH, orderBy: { number: 'asc' } })).map((t) => row(t, c, ctx));
}

async function transferFor(tx: Tx, c: Context, id: string) {
  // Held until this is saved: a second person pressing at the same time waits, then reads the decision.
  if (await tx.transfer.findUnique({ where: { id }, select: { id: true } })) await tx.$queryRaw`SELECT id FROM transfers WHERE id = ${id}::uuid FOR UPDATE`;
  const t = await tx.transfer.findUnique({ where: { id }, include: WITH });
  if (!t || !(sees(c.access, t.fromSiteId) || (t.status === 'approved' && sees(c.access, t.toSiteId)))) throw notFound('Transfer');
  return t;
}

/** Takes the request in its present state, so two people pressing at once cannot both decide it. */
async function settle(tx: Tx, t: Full, data: Prisma.TransferUncheckedUpdateManyInput) {
  const { count } = await tx.transfer.updateMany({ where: { id: t.id, status: t.status }, data });
  if (!count) throw inUse(`${t.number} was already decided. Reload the page.`);
  return tx.transfer.findUniqueOrThrow({ where: { id: t.id }, include: WITH });
}

/** Approves or refuses requests, all or none. */
export async function decideTransfers(tx: Tx, ctx: AuthCtx, i: { ids: string[]; approve: boolean; note?: string | null }) {
  const c = await look(tx, ctx);
  assertCan(c.access, 'employees', 'view');
  const out = [];
  for (const id of [...new Set(i.ids)].sort()) {
    const t = await transferFor(tx, c, id);
    if (!mayApproveAt(c.access, t)) throw forbidden('You need the right to approve transfers at both sites.');
    if (t.status !== 'pending') throw inUse(`${t.number} was already decided. Reload the page.`);
    const own = t.requestedById === ctx.userId, start = iso(t.startDate);
    if (i.approve) {
      if (own && !ownAllowed(c, t.employee.category)) throw forbidden(`You asked for ${t.number} yourself. Someone else must approve it.`);
      const open = await checkMove(tx, c, t.employee, { fromSiteId: t.fromSiteId, toSiteId: t.toSiteId, startDate: start });
      await openSite(tx, t.toSiteId);
      needBackdate(c, start, [t.fromSiteId, t.toSiteId], `The start date of ${t.number} has passed. `);
      await move(tx, ctx, c, open, { employeeId: t.employeeId, name: t.employee.name, toSiteId: t.toSiteId, startDate: start });
    }
    const saved = await settle(tx, t, { status: i.approve ? 'approved' : 'refused', decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: new Date(), note: i.note ?? null });
    await audit(tx, ctx, {
      action: i.approve ? 'approve' : 'refuse', entity: 'transfer', recordId: t.employeeId, siteId: t.fromSiteId, before: { transfer: t.number, status: t.status },
      after: { ...forLog(saved), note: saved.note, ...(own ? { ownRequest: true } : {}) },
    });
    out.push(row(saved, c, ctx));
  }
  return out;
}

/** Withdraws a request, or takes back an approved transfer: the person stays at the old site as if it had never been. */
export async function cancelTransfer(tx: Tx, ctx: AuthCtx, id: string, note: string | null) {
  const c = await look(tx, ctx);
  assertCan(c.access, 'employees', 'view');
  const t = await transferFor(tx, c, id);
  if (t.status === 'pending') assertCan(c.access, 'employees', 'change', t.fromSiteId);
  else if (t.status !== 'approved') throw badRequest(`${t.number} is already closed.`);
  else {
    if (!mayApproveAt(c.access, t)) throw forbidden('You need the right to approve transfers at both sites.');
    // Begun today or earlier: days at the new site would change hands.
    needBackdate(c, addDays(iso(t.startDate), -1), [t.fromSiteId, t.toSiteId]);
    await tx.$queryRaw`SELECT id FROM employees WHERE id = ${t.employeeId}::uuid FOR UPDATE`;
    const [last, before] = await tx.assignment.findMany({ where: { employeeId: t.employeeId }, orderBy: { fromDate: 'desc' }, take: 2 });
    if (!last || !before || last.toDate || last.siteId !== t.toSiteId || iso(last.fromDate) !== iso(t.startDate) || before.siteId !== t.fromSiteId) {
      throw badRequest('Something changed after this transfer. Make a new transfer instead.');
    }
    await openSite(tx, t.fromSiteId);
    await tx.assignment.delete({ where: { id: last.id } });
    await tx.assignment.update({ where: { id: before.id }, data: { toDate: null } });
    await keepAttendance(tx, t.employeeId, t.employee.name, String(c.settings.dateFormat));
  }
  const saved = await settle(tx, t, { status: 'cancelled', decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: new Date(), note });
  await audit(tx, ctx, { action: 'cancel', entity: 'transfer', recordId: t.employeeId, siteId: t.fromSiteId, before: { transfer: t.number, status: t.status }, after: { ...forLog(saved), note } });
  return row(saved, c, ctx);
}

/** A person who leaves takes their waiting request with them. */
export async function dropPending(tx: Tx, ctx: AuthCtx, employeeId: string) {
  const t = await tx.transfer.findFirst({ where: { employeeId, status: 'pending' }, include: WITH });
  if (!t) return;
  const saved = await settle(tx, t, { status: 'cancelled', decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: new Date(), note: 'Left work' });
  await audit(tx, ctx, { action: 'cancel', entity: 'transfer', recordId: employeeId, siteId: t.fromSiteId, before: { transfer: t.number, status: t.status }, after: { ...forLog(saved), note: saved.note } });
}
