import type { Prisma, Rule } from '@prisma/client';
import {
  addDays, can, clashKeys, cleanRule, formatDate, hasRight, payPeriod, ruleCategories, ruleClashes, ruleDef, ruleFor, sayBefore, scopeOf,
  type DatedRule, type EmployeeCategory, type ModuleKey, type RuleBefore, type RuleDef, type RuleScope, type RuleStatus, type RuleValue, type RuleWho,
} from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { audit } from '../../services/audit';
import { loadRules, toDated } from '../../services/rules';
import { badRequest, forbidden, inUse, notFound } from '../../utils/errors';
import { checkDate, context, homeOf, iso, toDate, type Context } from '../employees/employees.service';
import { usedDay } from '../payroll/locks';

/**
 * HR and payroll rules: dated values for the whole company, or for one project, site or person.
 *  - Changing a rule needs "Change HR rules" at EVERY site it counts for: a company rule needs it at all sites that are switched on.
 *  - A row in force is never rewritten. A new value ends the old one the day before; with a last day, the old value comes back after it.
 *  - Rules that contradict each other are refused, for every place and kind of worker the change touches.
 *  - Where the company asks for approval, requests.service.ts keeps the change until somebody says yes, then calls the same functions.
 * A change cannot start on a day an approved payroll paid for anyone the rule counts for (checkStart, payroll/locks.ts).
 */
export interface Place { scope: RuleScope; id: string | null; name: string; mayChange: boolean; mayApprove: boolean; maySee: boolean; backdate: boolean; covered: string[] }
/** Who asked for a change and who approved it. `approving`: the rights of the person approving count, not those of the one who asked. */
export interface Deed { approving: boolean; asked: { id: string; name: string }; decided?: { id: string; name: string } }

/** The company's places, and what this person may see and change there. `modules`: viewing one of them is enough to see a place. */
export async function placesOf(tx: Tx, ctx: AuthCtx, modules: ModuleKey[] = ['payroll']) {
  const c = await context(tx, ctx);
  const a = c.access;
  const sees = (s: string) => hasRight(a, 'rules.change', s) || hasRight(a, 'rules.approve', s) || modules.some((m) => can(a, m, 'view', s));
  if (!a.sites.some((s) => sees(s.id)) && a.role !== 'company_owner') throw forbidden();
  const sites = await tx.site.findMany({ orderBy: { code: 'asc' } });
  const projects = await tx.project.findMany({ orderBy: { name: 'asc' } });
  const place = (scope: RuleScope, id: string | null, name: string, covered: string[]): Place => ({
    scope, id, name, covered, maySee: scope === 'company' || covered.some(sees), mayChange: covered.length > 0 && covered.every((s) => hasRight(a, 'rules.change', s)),
    mayApprove: covered.length > 0 && covered.every((s) => hasRight(a, 'rules.approve', s)), backdate: covered.every((s) => hasRight(a, 'entry.backdate', s)),
  });
  const company = place('company', null, 'Whole company', sites.filter((s) => s.isActive).map((s) => s.id));
  const inProject = (id: string) => { const all = sites.filter((s) => s.projectId === id), on = all.filter((s) => s.isActive); return (on.length ? on : all).map((s) => s.id); };
  return {
    c, sites, company,
    projects: projects.map((p) => place('project', p.id, p.name, inProject(p.id))),
    places: sites.map((s) => place('site', s.id, s.name, [s.id])),
    person: (id: string, name: string, siteId: string): Place => {
      const p = place('employee', id, name, [siteId]);
      return can(a, 'employees', 'view', siteId) ? p : { ...p, maySee: false, mayChange: false, mayApprove: false };
    },
  };
}
export type View = Awaited<ReturnType<typeof placesOf>>;

export type Person = { id: string; name: string; number: string; category: string; assignments: { siteId: string; fromDate: Date }[] };
export const people = (tx: Tx, ids: string[]): Promise<Person[]> => tx.employee.findMany({
  where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, number: true, category: true, assignments: { select: { siteId: true, fromDate: true } } },
});
export const personPlace = (v: View, e: Person) => v.person(e.id, `${e.name} (${e.number})`, homeOf(e.assignments, v.c.today).siteId);

/** The place of a saved rule or request. `persons` = the people among them, by id. */
export const placeOf = (v: View, r: { employeeId: string | null; siteId: string | null; projectId: string | null }, persons: Map<string, Place>) =>
  (r.employeeId ? persons.get(r.employeeId) : r.siteId ? v.places.find((p) => p.id === r.siteId) : r.projectId ? v.projects.find((p) => p.id === r.projectId) : v.company);

export async function listRules(tx: Tx, v: View) {
  const rows = await tx.rule.findMany({ orderBy: [{ fromDate: 'desc' }, { createdAt: 'desc' }] });
  const persons = new Map((await people(tx, rows.flatMap((r) => r.employeeId ?? []))).map((e) => [e.id, personPlace(v, e)]));
  const show = (p: Place) => ({ id: p.id, name: p.name, mayChange: p.mayChange });
  return {
    today: v.c.today, mayChangeCompany: v.company.mayChange,
    projects: v.projects.filter((p) => p.maySee).map(show),
    sites: v.places.filter((p) => p.maySee).map((p) => { const s = v.sites.find((x) => x.id === p.id)!; return { ...show(p), isActive: s.isActive, projectId: s.projectId }; }),
    rows: rows.flatMap((r) => {
      const p = placeOf(v, r, persons);
      return p?.maySee ? [{
        ...toDated(r), scope: p.scope, place: p.name, before: r.before as RuleBefore, status: r.status as RuleStatus, reason: r.reason, note: r.note, resumed: !!r.resumesId,
        by: r.createdBy, at: r.createdAt.toISOString(), decidedBy: r.decidedBy, mayChange: p.mayChange && r.status === 'active',
      }] : [];
    }),
  };
}

// ---- Changing ----

export interface NewRule { key: string; scope: RuleScope; scopeId?: string | null; category?: EmployeeCategory | null; value: Record<string, unknown>; from: string; to?: string | null; reason: string }

/** One rule change at a time in a company, so two people cannot save values that contradict each other. */
export const lockRules = (tx: Tx, ctx: AuthCtx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`rules ${ctx.tenantId}`}, 0))`;

export async function findPlace(tx: Tx, v: View, i: Pick<NewRule, 'scope' | 'scopeId'>, d: RuleDef): Promise<{ place: Place; person?: Person }> {
  if (!d.scopes.includes(i.scope)) throw badRequest(d.scopes.length === 1 ? 'This rule is the same for the whole company.' : 'This rule cannot be set for one person.');
  if (i.scope === 'company') return { place: v.company };
  if (i.scope === 'employee') {
    const [e] = i.scopeId ? await people(tx, [i.scopeId]) : [];
    const place = e && personPlace(v, e);
    if (!place?.maySee) throw badRequest('Pick a person from the list.');
    return { place, person: e };
  }
  const place = (i.scope === 'site' ? v.places : v.projects).find((p) => p.id === i.scopeId);
  if (!place?.maySee) throw badRequest(`Pick a ${i.scope} from the list.`);
  return { place };
}

function needRight(p: Place, deed: Deed) {
  if (deed.approving) {
    if (!p.mayApprove) throw forbidden(`You cannot approve rule changes for ${p.scope === 'company' ? 'the whole company' : p.name}.`);
    return;
  }
  if (!p.mayChange) throw forbidden(p.scope === 'company' ? 'A rule for the whole company needs the right Change HR rules at every site.' : `You cannot change HR rules for ${p.name}.`);
}
async function checkStart(tx: Tx, v: View, p: Place, date: string, deed: Deed, d: RuleDef, category: string | null) {
  if (date < v.c.today && !p.backdate) {
    throw forbidden(deed.approving ? 'The first day has passed, so only people with Back-dating can approve this.' : 'You cannot change a rule for days before today. Ask your administrator to give you Back-dating.');
  }
  if (d.timing === 'now') return; // read on the day somebody decides: no payroll was worked out with it
  const place = p.scope === 'site' ? { siteId: p.id } : p.scope === 'project' ? { projectId: p.id } : p.scope === 'employee' ? { employeeIds: [p.id!] } : {};
  const used = await usedDay(tx, { from: date, ...place, ...(category ?? d.category ? { category: (category ?? d.category)! } : {}) });
  if (used) throw inUse(`Payroll ${used.number} has paid ${day(v.c, used.date)} with the rule as it was. Pick a first day after the days approved payrolls have paid.`);
}
const where = (key: string, p: Place, category: string | null): Prisma.RuleWhereInput => ({
  key, category, projectId: p.scope === 'project' ? p.id : null, siteId: p.scope === 'site' ? p.id : null, employeeId: p.scope === 'employee' ? p.id : null,
});
const day = (c: Context, d: string) => formatDate(d, String(c.settings.dateFormat));

/**
 * Compares the rules before and after a change and refuses what contradicts itself, at every place with rules of its own.
 * What was already so before this change does not stop it.
 */
async function guard(tx: Tx, v: View, d: RuleDef, before: DatedRule[], from: string) {
  const after = await loadRules(tx);
  const keys = clashKeys(d.key);
  if (keys.length) {
    const own = after.filter((r) => keys.includes(r.key));
    const site = (id: string) => v.sites.find((s) => s.id === id);
    const spots: { name: string; who: Omit<RuleWho, 'category'>; only?: string }[] = [{ name: 'For the whole company', who: {} }];
    for (const p of v.projects) if (own.some((r) => r.projectId === p.id)) spots.push({ name: `At ${p.name}`, who: { projectId: p.id } });
    const atSite = (id: string) => ({ siteId: id, projectId: site(id)?.projectId });
    for (const p of v.places) if (own.some((r) => r.siteId === p.id)) spots.push({ name: `At ${p.name}`, who: atSite(p.id!) });
    for (const e of await people(tx, own.flatMap((r) => r.employeeId ?? []))) {
      const place = personPlace(v, e);
      spots.push({ name: place.maySee ? `For ${place.name}` : 'For someone with a rule of their own', who: { employeeId: e.id, ...atSite(homeOf(e.assignments, v.c.today).siteId) }, only: e.category });
    }
    const dates = [...new Set([from, ...[...own, ...before.filter((r) => keys.includes(r.key))].flatMap((r) => [r.from, ...(r.to ? [addDays(r.to, 1)] : [])])])].filter((x) => x >= from).sort();
    for (const date of dates) for (const s of spots) for (const category of ruleCategories(d)) {
      if (s.only && s.only !== category) continue;
      const was = ruleClashes(before, { ...s.who, category }, date, d.key);
      const now = ruleClashes(after, { ...s.who, category }, date, d.key).find((m) => !was.includes(m));
      if (now) throw badRequest(`${s.name}, ${category}, from ${day(v.c, date)}: ${now}. Change the other rule first.`);
    }
  }
  if (d.noEnd) {
    // Each schedule must start where a period of the one before it ends.
    const rows = after.filter((r) => r.key === d.key).sort((a, b) => (a.from < b.from ? -1 : 1));
    for (const r of rows) {
      const old = ruleFor(rows, d.key, { category: d.category! }, addDays(r.from, -1)).value;
      const p = payPeriod(old, r.from);
      if (p.from !== r.from) throw badRequest(`${day(v.c, r.from)} is in the middle of a pay period. Start on ${day(v.c, p.from)} or ${day(v.c, addDays(p.to, 1))}.`);
    }
  }
}

const forLog = (r: Rule, p: Place) => ({
  rule: ruleDef(r.key)?.question ?? r.key, for: p.name, category: r.category, value: ruleDef(r.key)?.say(r.value as RuleValue), from: iso(r.fromDate), to: r.toDate && iso(r.toDate), reason: r.reason, status: r.status,
});
/** For the log: who asked, and whether the same person approved it. */
export const deedLog = (x: Deed) => (x.decided ? { askedBy: x.asked.name, ...(x.asked.id === x.decided.id ? { ownRequest: true } : {}) } : {});
export const logSite = (p: Place) => (p.scope === 'site' ? p.id! : undefined);

/** What counts at a place on a day, also when that comes from a wider rule: the site's project, or the site a person works at. */
export function countsNow(v: View, rows: DatedRule[], d: RuleDef, place: Place, person: Person | undefined, category: EmployeeCategory | null, date: string): RuleBefore {
  const siteId = person ? homeOf(person.assignments, v.c.today).siteId : place.scope === 'site' ? place.id : null;
  const at = { siteId, projectId: siteId ? v.sites.find((s) => s.id === siteId)?.projectId : place.scope === 'project' ? place.id : null, employeeId: person?.id };
  const value = (c: EmployeeCategory) => ruleFor(rows, d.key, { ...at, category: c }, date).value;
  const only = (person?.category ?? category ?? d.category) as EmployeeCategory | undefined;
  if (only) return value(only);
  return same(value('labor'), value('staff')) ? value('labor') : { labor: value('labor'), staff: value('staff') };
}

// The three functions below write to the rules. Call them with the lock held, through requests.service.ts.

export async function setRule(tx: Tx, ctx: AuthCtx, v: View, i: NewRule, deed: Deed) {
  const d = ruleDef(i.key);
  if (!d) throw badRequest('Unknown rule.');
  const { place, person } = await findPlace(tx, v, i, d);
  needRight(place, deed);
  const category = person || d.category || d.everybody ? null : i.category ?? null; // a person is one or the other already
  if (person && d.category && person.category !== d.category) throw badRequest(`This rule is only for ${d.category === 'labor' ? 'workers' : 'staff'}.`);
  const cleaned = cleanRule(d, i.value);
  if (cleaned.error !== undefined) throw badRequest(cleaned.error);
  checkDate(i.from, 'the first day');
  if (i.to) {
    if (d.noEnd) throw badRequest('This rule counts until it is changed, so it has no last day.');
    checkDate(i.to, 'the last day');
    if (i.to < i.from) throw badRequest('The last day is before the first day.');
  }
  await checkStart(tx, v, place, i.from, deed, d, category);

  const before = await loadRules(tx);
  const rows = (await tx.rule.findMany({ where: { ...where(i.key, place, category), status: 'active' }, orderBy: { fromDate: 'asc' } }));
  const current = rows.find((r) => iso(r.fromDate) <= i.from && (!r.toDate || iso(r.toDate) >= i.from));
  const next = rows.find((r) => iso(r.fromDate) > i.from);
  let to = i.to || null;
  if (next) {
    const starts = iso(next.fromDate);
    if (to && to >= starts) throw badRequest(`Another change is planned from ${day(v.c, starts)}. Pick an earlier last day, or remove that change first.`);
    to ??= addDays(starts, -1);
  }
  const who = { projectId: place.scope === 'project' ? place.id : null, siteId: place.scope === 'site' ? place.id : null, employeeId: person?.id };
  const was: RuleBefore = current ? current.value as RuleValue : countsNow(v, before, d, place, person, category, i.from);
  if (current && same(current.value as RuleValue, cleaned.value) && (current.toDate ? iso(current.toDate) : null) === to) throw badRequest('This is already the rule for those days.');

  const by = { createdBy: deed.asked.name, createdById: deed.asked.id, ...(deed.decided ? { decidedBy: deed.decided.name, decidedById: deed.decided.id, decidedAt: new Date() } : {}) };
  const oldTo = current?.toDate ? iso(current.toDate) : null;
  const sameDay = !!current && iso(current.fromDate) === i.from;
  if (current) await tx.rule.update({ where: { id: current.id }, data: sameDay ? { status: 'replaced' } : { toDate: toDate(addDays(i.from, -1)) } });
  const base = { tenantId: ctx.tenantId!, key: i.key, category, projectId: who.projectId, siteId: who.siteId, employeeId: who.employeeId ?? null };
  const made = await tx.rule.create({ data: {
    ...base, ...by, value: cleaned.value, before: was as Prisma.InputJsonValue, fromDate: toDate(i.from), toDate: to ? toDate(to) : null, status: 'active', reason: i.reason, cutId: current?.id ?? null,
  } });
  // A temporary rule: the old value comes back the day after.
  if (current && to && (!oldTo || oldTo > to)) {
    await tx.rule.create({ data: {
      ...base, ...by, value: current.value as Prisma.InputJsonValue, before: cleaned.value, fromDate: toDate(addDays(to, 1)), toDate: current.toDate, status: 'active', reason: current.reason, resumesId: current.id, cutId: made.id,
    } });
  }
  await guard(tx, v, d, before, i.from);
  await audit(tx, ctx, { action: 'create', entity: 'rule', recordId: made.id, siteId: logSite(place), before: { value: sayBefore(d, was) }, after: { ...forLog(made, place), ...deedLog(deed) } });
  return { id: made.id };
}
const sorted = (v: RuleValue) => JSON.stringify(Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))));
const same = (a: RuleValue, b: RuleValue) => sorted(a) === sorted(b);

/** A saved rule and its place. */
export async function ruleAt(tx: Tx, v: View, id: string) {
  const r = await tx.rule.findUnique({ where: { id } });
  const person = r?.employeeId ? (await people(tx, [r.employeeId]))[0] : undefined;
  const place = r && placeOf(v, r, new Map(person ? [[person.id, personPlace(v, person)]] : []));
  if (!r || !place?.maySee) throw notFound('Rule');
  return { r, place };
}
async function openRule(tx: Tx, v: View, id: string, deed: Deed) {
  const { r, place } = await ruleAt(tx, v, id);
  needRight(place, deed);
  if (r.status !== 'active') throw badRequest('This rule does not count any more.');
  return { r, place, d: ruleDef(r.key)!, before: await loadRules(tx) };
}

/** Gives a rule a last day. After it, the next wider rule counts: the site's, the project's, the company's. A temporary rule hands back to the old value. */
export async function endRule(tx: Tx, ctx: AuthCtx, v: View, id: string, i: { lastDay: string; reason: string }, deed: Deed) {
  const { r, place, d, before } = await openRule(tx, v, id, deed);
  if (d.noEnd) throw badRequest('This rule counts until it is changed. Enter the new value instead.');
  checkDate(i.lastDay, 'the last day');
  if (i.lastDay < iso(r.fromDate)) throw badRequest(`This rule starts on ${day(v.c, iso(r.fromDate))}. Remove it, or pick a later last day.`);
  if (r.toDate && i.lastDay >= iso(r.toDate)) throw badRequest(`This rule already ends on ${day(v.c, iso(r.toDate))}.`);
  await checkStart(tx, v, place, addDays(i.lastDay, 1), deed, d, r.category);
  const saved = await tx.rule.update({ where: { id }, data: { toDate: toDate(i.lastDay), note: i.reason } });
  const back = r.toDate && await tx.rule.findFirst({ where: { status: 'active', cutId: id, resumesId: { not: null }, fromDate: toDate(addDays(iso(r.toDate), 1)) } });
  if (back) await tx.rule.update({ where: { id: back.id }, data: { fromDate: toDate(addDays(i.lastDay, 1)) } });
  await guard(tx, v, d, before, addDays(i.lastDay, 1));
  await audit(tx, ctx, { action: 'update', entity: 'rule', recordId: id, siteId: logSite(place), before: forLog(r, place), after: { ...forLog(saved, place), reason: i.reason, ...deedLog(deed) } });
  return { id };
}

/** Takes back a change that has not started. The value it would have ended goes on. */
export async function removeRule(tx: Tx, ctx: AuthCtx, v: View, id: string, deed: Deed) {
  const { r, place, d, before } = await openRule(tx, v, id, deed);
  const from = iso(r.fromDate);
  if (from <= v.c.today) throw badRequest('This rule has started, so it stays in the history. Enter a new value, or give it a last day.');
  if (r.resumesId) throw badRequest('This is the old value coming back. Remove the temporary rule before it instead.');
  if (await tx.rule.count({ where: { status: 'active', cutId: id, resumesId: null } })) throw badRequest('A later change follows this one. Remove that one first.');
  await tx.rule.update({ where: { id }, data: { status: 'removed' } });
  const old = r.cutId ? await tx.rule.findUnique({ where: { id: r.cutId } }) : null;
  if (old?.status === 'active' && old.toDate && iso(old.toDate) === addDays(from, -1)) {
    const back = r.toDate ? await tx.rule.findFirst({ where: { status: 'active', resumesId: old.id, cutId: r.id, fromDate: toDate(addDays(iso(r.toDate), 1)) } }) : null;
    if (back) await tx.rule.update({ where: { id: back.id }, data: { status: 'removed' } });
    await tx.rule.update({ where: { id: old.id }, data: { toDate: back ? back.toDate : r.toDate } });
  } else if (old?.status === 'replaced') {
    // It took the place of another planned change that began on the same day: that one counts again.
    const back = r.toDate ? await tx.rule.findFirst({ where: { status: 'active', resumesId: old.id, cutId: r.id } }) : null;
    if (back) await tx.rule.update({ where: { id: back.id }, data: { status: 'removed' } });
    await tx.rule.update({ where: { id: old.id }, data: { status: 'active', toDate: back ? back.toDate : r.toDate } });
  }
  await guard(tx, v, d, before, from);
  await audit(tx, ctx, { action: 'delete', entity: 'rule', recordId: id, siteId: logSite(place), before: forLog(r, place), ...(deed.decided ? { after: deedLog(deed) } : {}) });
  return { id };
}
