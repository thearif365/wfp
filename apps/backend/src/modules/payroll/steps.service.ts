import { Prisma } from '@prisma/client';
import { BLOCKING, can, formatDate, hasRight, payrollLink, type NotificationKind, type PayrollRunDetail, type RunProblem, type RunStatus, type RunStep, type RunStepKind } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import type { Member } from '../../services/access';
import { assertCan } from '../../services/access';
import { audit } from '../../services/audit';
import { members, notify } from '../../services/notify';
import { getSettings } from '../../services/settings';
import { badRequest, forbidden, inUse } from '../../utils/errors';
import { context, iso, toDate, type Context } from '../employees/employees.service';
import { nextDocNumber } from '../../services/sequence';
import { approvesAt, findRun, getRun, mayAt, OPEN, outOfDate, paysAt, prepared, stepRules, type RunRecord } from './runs.service';

/**
 * The steps of a payroll after it is calculated (docs/ARCHITECTURE.md section 8):
 *   payroll.steps = review:  calculated → (submit) pending → (approve) approved;  pending → (send back) review
 *   payroll.steps = approve: calculated → (approve) approved
 *   approved → (finalize) finalized → (all marked paid) paid;  approved → (undo) back;  finalized | paid → (reverse) reversed
 * Approving, finalizing and reversing need "Approve payroll" at every site of the run; marking paid "Mark payroll paid".
 * own.payroll says whether whoever prepared it may approve it. Finalize writes the advance recoveries and uses the one-off amounts.
 */

interface Ctx { c: Context; run: RunRecord; sites: string[] }
async function load(tx: Tx, ctx: AuthCtx, id: string): Promise<Ctx> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'view');
  const { run, sites } = await findRun(tx, c, id, 'view');
  return { c, run, sites };
}
const byRun = (c: Context) => String(c.settings.payMarking ?? 'person') === 'run';
const place = (run: RunRecord) => (run.scope === 'company' ? 'Whole company' : run.site?.name ?? run.project?.name ?? '');
const stepped = (run: RunRecord, ctx: AuthCtx, step: RunStepKind, note?: string | null) =>
  [...run.steps as unknown as RunStep[], { step, by: ctx.name, at: new Date().toISOString(), ...(note ? { note } : {}) }] as unknown as Prisma.InputJsonValue;
const blocking = (run: RunRecord) => (run.problems as unknown as RunProblem[]).filter((p) => (BLOCKING as string[]).includes(p.kind)).length;

async function mustBeReady(tx: Tx, run: RunRecord, what: string) {
  if (blocking(run)) throw badRequest(`Put right what holds the payroll up first (days not entered, drafts, missing wages), then calculate it again. Then ${what}.`);
  if (await outOfDate(tx, run.id, run.inputHash)) throw badRequest(`Attendance, wages or rules changed since this payroll was calculated. Calculate it again, then ${what}.`);
}
function needApprover(x: Ctx) {
  if (!approvesAt(x.c, x.sites)) throw forbidden('Approving payroll needs the right "Approve payroll" at every site of this payroll.');
}

/** Tells people who may see payroll at every site of the run. */
async function tell(tx: Tx, ctx: AuthCtx, x: Ctx, kind: NotificationKind, who: (m: Member) => boolean, more: { approved?: boolean; note?: string | null } = {}) {
  const all = await members(tx, ctx.tenantId!);
  const to = all.filter((m) => x.sites.every((s) => can(m.access, 'payroll', 'view', s)) && who(m));
  await notify(tx, ctx.tenantId!, to, {
    kind, link: payrollLink(x.run.category, x.run.id),
    data: { number: x.run.number, place: place(x.run), date: iso(x.run.periodFrom), to: iso(x.run.periodTo), category: x.run.category as 'labor', by: ctx.name, ...more },
  }, ctx.userId);
}
const approvers = (x: Ctx) => (m: Member) => x.sites.every((s) => hasRight(m.access, 'payroll.approve', s));
const payers = (x: Ctx) => (m: Member) => x.sites.every((s) => hasRight(m.access, 'payroll.pay', s));
const preparers = (x: Ctx) => (m: Member) => m.id === x.run.calculatedById || m.id === x.run.submittedById;

async function move(tx: Tx, ctx: AuthCtx, x: Ctx, status: RunStatus, step: RunStepKind, data: Prisma.PayrollRunUpdateInput = {}, note?: string | null) {
  await tx.payrollRun.update({ where: { id: x.run.id }, data: { status, steps: stepped(x.run, ctx, step, note), ...data } });
  await audit(tx, ctx, { action: step, entity: 'payroll', recordId: x.run.id, siteId: x.run.siteId ?? undefined, before: { status: x.run.status }, after: { status, ...(note ? { note } : {}) } });
}

/** HR sends a checked payroll for approval (payroll.steps = review). */
export async function submitRun(tx: Tx, ctx: AuthCtx, id: string): Promise<PayrollRunDetail> {
  const x = await load(tx, ctx, id);
  if (!mayAt(x.c, x.sites, 'edit')) throw forbidden('You may not send this payroll for approval.');
  const { steps } = await stepRules(tx, x.c, x.run);
  if (steps !== 'review') throw badRequest('This payroll needs no sending: the rules say it is approved at once.');
  if (x.run.status !== 'calculated' && x.run.status !== 'review') throw badRequest('Only a calculated payroll, or one sent back, can be sent for approval.');
  await mustBeReady(tx, x.run, 'send it');
  await move(tx, ctx, x, 'pending', 'submit', { submittedById: ctx.userId! });
  await tell(tx, ctx, x, 'payroll.pending', approvers(x));
  return getRun(tx, ctx, id);
}

/** The approver sends it back to HR with a note. */
export async function sendBackRun(tx: Tx, ctx: AuthCtx, id: string, note: string): Promise<PayrollRunDetail> {
  const x = await load(tx, ctx, id);
  needApprover(x);
  if (x.run.status !== 'pending') throw badRequest('Only a payroll waiting for approval can be sent back.');
  await move(tx, ctx, x, 'review', 'return', {}, note);
  await tell(tx, ctx, x, 'payroll.decided', preparers(x), { approved: false, note });
  return getRun(tx, ctx, id);
}

export async function approveRun(tx: Tx, ctx: AuthCtx, id: string): Promise<PayrollRunDetail> {
  const x = await load(tx, ctx, id);
  needApprover(x);
  const { steps, ownOk } = await stepRules(tx, x.c, x.run);
  const from: RunStatus[] = steps === 'review' ? ['pending'] : OPEN;
  if (!from.includes(x.run.status as RunStatus)) throw badRequest(steps === 'review' ? 'This payroll must be sent for approval first.' : 'Only a payroll not approved yet can be approved.');
  if (!ownOk && prepared(x.run, ctx.userId)) throw forbidden('You prepared this payroll. Someone else must approve it.');
  await mustBeReady(tx, x.run, 'approve it');
  await move(tx, ctx, x, 'approved', 'approve', { approvedBy: ctx.name, approvedAt: new Date() });
  await tell(tx, ctx, x, 'payroll.decided', preparers(x), { approved: true });
  return getRun(tx, ctx, id);
}

/** Takes an approval back before finalize, e.g. to calculate again after a late correction. */
export async function unapproveRun(tx: Tx, ctx: AuthCtx, id: string, note: string): Promise<PayrollRunDetail> {
  const x = await load(tx, ctx, id);
  needApprover(x);
  if (x.run.status !== 'approved') throw badRequest('Only an approved payroll that is not finalized can have its approval taken back.');
  const { steps } = await stepRules(tx, x.c, x.run);
  await move(tx, ctx, x, steps === 'review' ? 'pending' : 'calculated', 'unapprove', { approvedBy: null, approvedAt: null }, note);
  return getRun(tx, ctx, id);
}

/** Final: advance recoveries are written, one-off amounts are used up, and the wages can be paid. */
export async function finalizeRun(tx: Tx, ctx: AuthCtx, id: string): Promise<PayrollRunDetail> {
  const x = await load(tx, ctx, id);
  needApprover(x);
  if (x.run.status !== 'approved') throw badRequest('Only an approved payroll can be finalized.');
  if (await outOfDate(tx, x.run.id, x.run.inputHash)) throw badRequest('Attendance, wages or rules changed since this payroll was approved. Take the approval back, calculate it again, and approve it again.');
  const items = await tx.payrollItem.findMany({ where: { runId: id, active: true }, include: { lines: { where: { OR: [{ kind: 'advance' }, { code: 'adjustment' }] } } } });
  const day = x.run.periodTo;
  const recoveries = items.flatMap((i) => i.lines.filter((l) => l.kind === 'advance' && l.refId).map((l) => ({
    tenantId: ctx.tenantId!, advanceId: l.refId!, date: day, amount: l.amount, kind: 'payroll', payrollItemId: i.id, note: `Payroll ${x.run.number}`, madeBy: ctx.name, madeById: ctx.userId!,
  })));
  if (recoveries.length) await tx.advanceRecovery.createMany({ data: recoveries });
  for (const i of items) {
    const ids = i.lines.filter((l) => l.code === 'adjustment' && l.refId).map((l) => l.refId!);
    if (!ids.length) continue;
    const { count } = await tx.payrollAdjustment.updateMany({ where: { id: { in: ids }, payrollItemId: null }, data: { payrollItemId: i.id } });
    if (count !== ids.length) throw inUse(`A one-off amount of ${i.employeeName} was used by another payroll just now. Take the approval back and calculate this payroll again.`);
  }
  // Wage slip numbers, in employee number order, from the series of each worker's site and the period's financial year.
  for (const i of [...items].sort((a, b) => a.employeeNumber.localeCompare(b.employeeNumber, undefined, { numeric: true }))) {
    if (!i.slipNumber) await tx.payrollItem.update({ where: { id: i.id }, data: { slipNumber: await nextDocNumber(tx, ctx.tenantId!, x.run.category === 'staff' ? 'PS' : 'WS', i.siteId, iso(x.run.periodTo)) } });
  }
  await move(tx, ctx, x, 'finalized', 'finalize', { finalizedAt: new Date() });
  await tell(tx, ctx, x, 'payroll.finalized', payers(x));
  return getRun(tx, ctx, id);
}

/** Marks wages paid, to some people or to all who are not marked yet. When all are, the payroll is "Paid". */
export async function markPaid(tx: Tx, ctx: AuthCtx, id: string, i: { itemIds?: string[]; all?: boolean; date: string }): Promise<PayrollRunDetail> {
  const x = await load(tx, ctx, id);
  if (!paysAt(x.c, x.sites)) throw forbidden('Marking payroll paid needs the right "Mark payroll paid" at every site of this payroll.');
  if (x.run.status !== 'finalized' && x.run.status !== 'paid') throw badRequest('Only a finalized payroll can be marked paid.');
  if (i.date > x.c.today) throw badRequest('The day paid cannot be in the future.');
  if (i.date < iso(x.run.periodFrom)) throw badRequest('The day paid cannot be before the pay period.');
  // Business rule payMarking: 'run' = the whole payroll is marked paid at once, never person by person.
  if (byRun(x.c) && !i.all) throw badRequest('This company marks the whole payroll paid at once. Use "Mark paid" for everybody.');
  const where: Prisma.PayrollItemWhereInput = { runId: id, active: true, paidOn: null, ...(i.all ? {} : { id: { in: i.itemIds ?? [] } }) };
  const { count } = await tx.payrollItem.updateMany({ where, data: { paidOn: toDate(i.date), paidBy: ctx.name, paidById: ctx.userId! } });
  if (!count) throw badRequest(i.all ? 'Everybody in this payroll is marked paid already.' : 'Pick the people who were paid.');
  const left = await tx.payrollItem.count({ where: { runId: id, active: true, paidOn: null } });
  await move(tx, ctx, x, left ? 'finalized' : 'paid', 'paid', {}, `${count === 1 ? '1 person' : `${count} people`}, paid on ${formatDate(i.date, String((await getSettings(tx, ctx.tenantId!)).dateFormat ?? 'DD/MM/YYYY'))}`);
  return getRun(tx, ctx, id);
}

/** Takes the paid mark off (entered by mistake). */
export async function markUnpaid(tx: Tx, ctx: AuthCtx, id: string, itemIds: string[]): Promise<PayrollRunDetail> {
  const x = await load(tx, ctx, id);
  if (!paysAt(x.c, x.sites)) throw forbidden('This needs the right "Mark payroll paid" at every site of this payroll.');
  if (x.run.status !== 'finalized' && x.run.status !== 'paid') throw badRequest('Only a finalized payroll has paid marks.');
  // With payMarking 'run' the paid mark comes off everybody together, as it went on.
  const { count } = await tx.payrollItem.updateMany({ where: { runId: id, active: true, ...(byRun(x.c) ? {} : { id: { in: itemIds } }), paidOn: { not: null } }, data: { paidOn: null, paidBy: null, paidById: null } });
  if (!count) throw badRequest('Pick people who are marked paid.');
  await move(tx, ctx, x, 'finalized', 'unpaid', {}, count === 1 ? '1 person' : `${count} people`);
  return getRun(tx, ctx, id);
}

/**
 * Reverses a finalized payroll, with a reason. It stays as it was, marked "Reversed"; its people are free for a new payroll of the
 * same period. Advance recoveries are given back and one-off amounts are free again. What was already paid to somebody is taken in
 * the new payroll (a one-off deduction), and so is a correction of it that another payroll paid.
 */
export async function reverseRun(tx: Tx, ctx: AuthCtx, id: string, reason: string): Promise<PayrollRunDetail> {
  const x = await load(tx, ctx, id);
  needApprover(x);
  if (x.run.status !== 'finalized' && x.run.status !== 'paid') throw badRequest('Only a finalized payroll can be reversed. Before that, take the approval back, or delete it.');
  const items = await tx.payrollItem.findMany({ where: { runId: id, active: true } });
  const paid = items.filter((i) => i.paidOn);
  if (paid.length && !paysAt(x.c, x.sites)) throw forbidden('Some wages of this payroll are marked paid. Reversing it also needs the right "Mark payroll paid".');
  const ids = items.map((i) => i.id), forDate = x.run.periodFrom, by = { madeBy: ctx.name, madeById: ctx.userId! };

  await tx.advanceRecovery.deleteMany({ where: { payrollItemId: { in: ids } } });
  await tx.payrollAdjustment.updateMany({ where: { payrollItemId: { in: ids } }, data: { payrollItemId: null } });
  // Corrections of it not paid yet are worked out anew with the new payroll; those another payroll paid are taken back there.
  await tx.payrollAdjustment.deleteMany({ where: { correctsItemId: { in: ids }, payrollItemId: null } });
  const settled = await tx.payrollAdjustment.findMany({ where: { correctsItemId: { in: ids }, payrollItemId: { not: null } } });
  const back: Prisma.PayrollAdjustmentCreateManyInput[] = [
    ...paid.filter((i) => Number(i.net) > 0).map((i) => ({ tenantId: ctx.tenantId!, employeeId: i.employeeId, kind: 'deduction', amount: i.net, forDate, source: 'reversal', reason: `Already paid by payroll ${x.run.number}, which was reversed`, ...by })),
    ...settled.map((a) => ({ tenantId: ctx.tenantId!, employeeId: a.employeeId, kind: a.kind === 'earning' ? 'deduction' : 'earning', amount: a.amount, forDate, source: 'reversal', reason: `${a.reason}: already settled, payroll ${x.run.number} was reversed`, ...by })),
  ];
  if (back.length) await tx.payrollAdjustment.createMany({ data: back });
  await tx.payrollItem.updateMany({ where: { id: { in: ids } }, data: { active: false } });
  await move(tx, ctx, x, 'reversed', 'reverse', { reversedAt: new Date(), reverseReason: reason }, reason);
  return getRun(tx, ctx, id);
}
