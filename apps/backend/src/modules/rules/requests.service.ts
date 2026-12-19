import type { Prisma, RuleRequest } from '@prisma/client';
import { cleanRule, ruleDef, ruleFor, type DatedRule, type EmployeeCategory, type RuleBefore, type RuleDef, type RuleRequestAction, type RuleRequestStatus, type RuleScope, type RuleValue } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { audit } from '../../services/audit';
import { loadRules } from '../../services/rules';
import { forbidden, inUse, notFound } from '../../utils/errors';
import { iso, toDate } from '../employees/employees.service';
import { countsNow, endRule, findPlace, listRules, lockRules, logSite, people, personPlace, placeOf, placesOf, removeRule, ruleAt, setRule, type Deed, type NewRule, type Person, type Place, type View } from './rules.service';

/**
 * Every change of a rule comes through here. While "rules.approval" says no (the starting value) it counts at once. Otherwise it waits in
 * `rule_requests`, where nothing reads it, until somebody with "Approve rule changes" at every site it counts for says yes.
 *  - When asked, the change is tried and taken back, so a mistake or a contradiction is refused at once and not days later.
 *  - When approved, everything is checked again: the rules may have changed meanwhile.
 *  - Approving your own request is the rule "own.rules". If nobody else could approve it, you may: otherwise a company with one
 *    Super Administrator could never change a rule again, not even that one.
 * Switching approval off again is itself a change that needs approval.
 */
export type Ask = { action: 'set'; rule: NewRule } | { action: 'end'; id: string; lastDay: string; reason: string } | { action: 'remove'; id: string };

interface Approval { on: boolean; mayOwn: (p: Place) => boolean }
async function approval(tx: Tx, ctx: AuthCtx, v: View): Promise<Approval> {
  const rows = await loadRules(tx, ['rules.approval', 'own.rules']);
  const yes = (key: string) => ruleFor(rows, key, { category: 'labor' }, v.c.today).value.yes === true;
  const own = yes('own.rules');
  const others = own ? [] : await tx.user.findMany({ where: { tenantId: ctx.tenantId!, isActive: true, id: { not: ctx.userId } }, select: { role: true, siteAccess: { select: { siteId: true, permissions: true } } } });
  const could = (p: Place) => others.some((u) => u.role === 'company_owner' || (p.covered.length > 0 && p.covered.every((s) => u.siteAccess.some((a) => a.siteId === s
    && a.permissions.includes('rules.approve') && (p.scope !== 'employee' || a.permissions.some((k) => k.startsWith('employees.')))))));
  return { on: yes('rules.approval'), mayOwn: (p) => p.mayApprove && (own || !could(p)) };
}
const apply = async (tx: Tx, ctx: AuthCtx, v: View, a: Ask, deed: Deed) =>
  (a.action === 'set' ? setRule(tx, ctx, v, a.rule, deed) : a.action === 'end' ? endRule(tx, ctx, v, a.id, a, deed) : removeRule(tx, ctx, v, a.id, deed));
const me = async (tx: Tx, ctx: AuthCtx) => ({ id: ctx.userId, name: (await tx.user.findUniqueOrThrow({ where: { id: ctx.userId } })).name });

/** Saves a change, or keeps it until it is approved. `approve` = also say yes to it, where this person may. */
export async function changeRules(tx: Tx, ctx: AuthCtx, a: Ask, approve?: boolean) {
  await lockRules(tx, ctx);
  const v = await placesOf(tx, ctx);
  const ap = await approval(tx, ctx, v);
  const asked = await me(tx, ctx);
  if (!ap.on) return { ...await apply(tx, ctx, v, a, { approving: false, asked }), waiting: false };

  // Tried first: it needs the right to change, also when the same person approves it.
  await tx.$executeRawUnsafe('SAVEPOINT try_rule');
  await apply(tx, ctx, v, a, { approving: false, asked });
  await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT try_rule');
  const s = await subject(tx, v, a);
  if (approve) {
    if (!s.place.mayApprove) throw forbidden('You cannot approve rule changes here. Send it for approval instead.');
    if (!ap.mayOwn(s.place)) throw forbidden('Someone else must approve your change. Send it for approval instead.');
    return { ...await apply(tx, ctx, v, a, { approving: true, asked, decided: asked }), waiting: false };
  }
  const same = { key: s.data.key, category: s.data.category, projectId: s.data.projectId, siteId: s.data.siteId, employeeId: s.data.employeeId };
  const other = await tx.ruleRequest.findFirst({ where: { ...same, status: 'pending' } });
  if (other) throw inUse(`A change of this rule for ${s.place.name} already waits for approval, asked for by ${other.askedBy}. Withdraw it first.`);
  const made = await tx.ruleRequest.create({ data: { ...s.data, tenantId: ctx.tenantId!, askedBy: asked.name, askedById: asked.id } });
  await audit(tx, ctx, { action: 'create', entity: 'rule_request', recordId: made.id, siteId: logSite(s.place), after: forLog(made, s.place) });
  return { id: made.id, waiting: true };
}

type Subject = Omit<Prisma.RuleRequestUncheckedCreateInput, 'tenantId' | 'askedBy' | 'askedById'>;
/** What a request is about, as it is kept. The change was tried just before, so it is known to be right. */
async function subject(tx: Tx, v: View, a: Ask): Promise<{ place: Place; data: Subject }> {
  if (a.action === 'set') {
    const i = a.rule, d = ruleDef(i.key)!;
    const { place, person } = await findPlace(tx, v, i, d);
    const at = (s: RuleScope) => (place.scope === s ? place.id : null);
    return { place, data: {
      action: 'set', key: i.key, projectId: at('project'), siteId: at('site'), employeeId: at('employee'), category: person || d.category || d.everybody ? null : i.category ?? null,
      value: cleanValue(d, i.value) as Prisma.InputJsonValue, fromDate: toDate(i.from), toDate: i.to ? toDate(i.to) : null, reason: i.reason,
    } };
  }
  const { r, place } = await ruleAt(tx, v, a.id);
  return { place, data: {
    action: a.action, key: r.key, projectId: r.projectId, siteId: r.siteId, employeeId: r.employeeId, category: r.category, value: r.value as Prisma.InputJsonValue,
    fromDate: r.fromDate, toDate: a.action === 'end' ? toDate(a.lastDay) : r.toDate, ruleId: r.id, reason: a.action === 'end' ? a.reason : 'Not needed any more',
  } };
}
const cleanValue = (d: RuleDef, raw: Record<string, unknown>) => cleanRule(d, raw).value!;
const askOf = (r: RuleRequest): Ask => {
  if (r.action === 'remove') return { action: 'remove', id: r.ruleId! };
  if (r.action === 'end') return { action: 'end', id: r.ruleId!, lastDay: iso(r.toDate!), reason: r.reason };
  return { action: 'set', rule: {
    key: r.key, scope: r.employeeId ? 'employee' : r.siteId ? 'site' : r.projectId ? 'project' : 'company', scopeId: r.employeeId ?? r.siteId ?? r.projectId, category: r.category as EmployeeCategory | null,
    value: r.value as RuleValue, from: iso(r.fromDate), to: r.toDate && iso(r.toDate), reason: r.reason,
  } };
};
const WHAT: Record<RuleRequestAction, string> = { set: 'New value', end: 'End the rule', remove: 'Remove a planned change' };
const forLog = (r: RuleRequest, p: Place) => ({
  rule: ruleDef(r.key)?.question ?? r.key, request: WHAT[r.action as RuleRequestAction], for: p.name, category: r.category, value: ruleDef(r.key)?.say(r.value as RuleValue), from: iso(r.fromDate), to: r.toDate && iso(r.toDate),
  reason: r.reason, askedBy: r.askedBy, status: r.status,
});

const personsOf = (tx: Tx, rows: { employeeId: string | null }[]) => people(tx, rows.flatMap((r) => r.employeeId ?? []));

async function openRequest(tx: Tx, ctx: AuthCtx, id: string) {
  await lockRules(tx, ctx);
  const v = await placesOf(tx, ctx);
  const r = await tx.ruleRequest.findUnique({ where: { id } });
  const place = r && placeOf(v, r, new Map((await personsOf(tx, [r])).map((e) => [e.id, personPlace(v, e)])));
  if (!r || !place?.maySee) throw notFound('Change');
  return { v, r, place };
}
function stillWaits(r: RuleRequest) {
  if (r.status !== 'pending') throw inUse('This change was already decided. Reload the page.');
}
async function settle(tx: Tx, ctx: AuthCtx, r: RuleRequest, place: Place, status: RuleRequestStatus, action: string, note: string | null) {
  const by = await me(tx, ctx);
  const saved = await tx.ruleRequest.update({ where: { id: r.id }, data: { status, decidedBy: by.name, decidedById: by.id, decidedAt: new Date(), note } });
  await audit(tx, ctx, { action, entity: 'rule_request', recordId: r.id, siteId: logSite(place), before: { status: 'pending' }, after: { ...forLog(saved, place), note, ...(status === 'approved' && r.askedById === by.id ? { ownRequest: true } : {}) } });
  return { id: r.id };
}

export async function decideRequest(tx: Tx, ctx: AuthCtx, id: string, yes: boolean, note: string | null) {
  const { v, r, place } = await openRequest(tx, ctx, id);
  if (!place.mayApprove) throw forbidden('You need the right "Approve rule changes" at every site this rule counts for.');
  stillWaits(r);
  if (yes) {
    if (r.askedById === ctx.userId && !(await approval(tx, ctx, v)).mayOwn(place)) throw forbidden('You asked for this change yourself. Someone else must approve it.');
    await apply(tx, ctx, v, askOf(r), { approving: true, asked: { id: r.askedById, name: r.askedBy }, decided: await me(tx, ctx) });
  }
  return settle(tx, ctx, r, place, yes ? 'approved' : 'refused', yes ? 'approve' : 'refuse', note);
}

/** Withdraws a change that waits: whoever asked for it, or may change the rules there. */
export async function cancelRequest(tx: Tx, ctx: AuthCtx, id: string) {
  const { r, place } = await openRequest(tx, ctx, id);
  if (r.askedById !== ctx.userId && !place.mayChange) throw forbidden();
  stillWaits(r);
  return settle(tx, ctx, r, place, 'cancelled', 'cancel', null);
}

/** The rules screen: the rules, and the changes that wait or were not approved. An approved one is simply a rule, with the name of who approved it. */
export async function ruleBook(tx: Tx, ctx: AuthCtx) {
  const v = await placesOf(tx, ctx);
  const ap = await approval(tx, ctx, v);
  const rows = await tx.ruleRequest.findMany({ where: { status: { not: 'approved' } }, orderBy: { askedAt: 'desc' } });
  const persons = new Map<string, Person>((await personsOf(tx, rows)).map((e) => [e.id, e]));
  const active: DatedRule[] = await loadRules(tx);
  const list = await listRules(tx, v);
  const own = (p: Place | undefined) => !!p && ap.mayOwn(p);

  const show = (r: RuleRequest, p: Place, d: RuleDef, person?: Person) => {
    const waits = r.status === 'pending', mine = r.askedById === ctx.userId, from = iso(r.fromDate), category = r.category as EmployeeCategory | null;
    return {
      id: r.id, action: r.action as RuleRequestAction, key: r.key, scope: p.scope, place: p.name, category, value: r.value as RuleValue,
      now: (r.action === 'set' && waits ? countsNow(v, active, d, p, person, category, from) : null) as RuleBefore | null,
      from, to: r.toDate && iso(r.toDate), reason: r.reason, status: r.status as RuleRequestStatus, by: r.askedBy, at: r.askedAt.toISOString(), decidedBy: r.decidedBy, note: r.note,
      mayDecide: waits && p.mayApprove, /** The rule wants somebody else to approve it. */ needsOther: waits && mine && !ap.mayOwn(p), mayCancel: waits && (mine || p.mayChange),
    };
  };
  return {
    ...list, approval: ap.on, mayApproveCompany: own(v.company),
    projects: list.projects.map((p) => ({ ...p, mayApprove: own(v.projects.find((x) => x.id === p.id)) })),
    sites: list.sites.map((s) => ({ ...s, mayApprove: own(v.places.find((x) => x.id === s.id)) })),
    requests: rows.flatMap((r) => {
      const person = r.employeeId ? persons.get(r.employeeId) : undefined;
      const p = placeOf(v, r, new Map(person ? [[person.id, personPlace(v, person)]] : []));
      const d = ruleDef(r.key);
      return p?.maySee && d ? [show(r, p, d, person)] : [];
    }),
  };
}
