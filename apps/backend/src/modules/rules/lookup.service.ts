import { dayKind, readingDay, ruleCategories, RULES, rulesFor, scopeOf, startValue, type DatedRule, type EmployeeCategory, type Stay } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { toDated } from '../../services/rules';
import { notFound } from '../../utils/errors';
import { loadHolidays } from '../calendar/holidays.service';
import { checkDate, homeOf, iso } from '../employees/employees.service';
import { personPlace, placesOf } from './rules.service';

/**
 * "Which rule applies?": every rule as it counts for one person on one day, where it comes from, and the values it stands above.
 * It asks the same shared functions as attendance and payroll, so the screen cannot disagree with the pay.
 * Needs the rules and the person at their site of today. Where the person was at a site the reader may not see, nothing of it is told.
 */
export async function rulesForPerson(tx: Tx, ctx: AuthCtx, id: string, date: string) {
  checkDate(date, 'the day');
  const v = await placesOf(tx, ctx);
  const e = await tx.employee.findUnique({ where: { id }, include: { assignments: { orderBy: { fromDate: 'asc' } } } });
  const own = e && personPlace(v, e);
  if (!e || !own?.maySee) throw notFound('Employee');
  const category = e.category as EmployeeCategory;
  const siteOf = (siteId: string) => v.sites.find((s) => s.id === siteId)!;
  const maySee = (siteId: string) => !!v.places.find((p) => p.id === siteId)?.maySee;
  const stays: Stay[] = e.assignments.map((a) => ({ siteId: a.siteId, projectId: siteOf(a.siteId).projectId, from: iso(a.fromDate), to: a.toDate && iso(a.toDate) }));
  const person = { category, employeeId: id, stays };
  const about = { id, name: e.name, number: e.number, category, site: siteOf(homeOf(e.assignments, v.c.today).siteId).name, firstDay: stays[0]!.from, lastDay: stays.at(-1)!.to };

  const now = stays.find((s) => s.from <= date && (!s.to || s.to >= date));
  if (!now) return { date, person: about, working: false, site: null, project: null, day: null, rules: [] };
  const open = maySee(now.siteId);

  const saved = new Map((await tx.rule.findMany({ where: { status: 'active' } })).map((r) => [r.id, r]));
  const rows = [...saved.values()].map(toDated);
  const from = (r: DatedRule) => {
    const s = saved.get(r.id)!, scope = scopeOf(r);
    const place = scope === 'employee' ? own.name : scope === 'site' ? siteOf(r.siteId!).name : scope === 'project' ? v.projects.find((p) => p.id === r.projectId)!.name : 'Whole company';
    return { scope, place, category: r.category, value: r.value, from: r.from, to: r.to, reason: s.resumesId ? 'The earlier value again' : s.reason, by: s.createdBy, decidedBy: s.decidedBy };
  };
  return {
    date, person: about, working: true,
    site: open ? siteOf(now.siteId).name : 'Another site', project: open ? v.projects.find((p) => p.id === now.projectId)?.name ?? null : null,
    day: open ? dayKind(rows, await loadHolidays(tx), { category, employeeId: id, siteId: now.siteId, projectId: now.projectId }, date) : null,
    rules: RULES.filter((d) => !d.everybody && ruleCategories(d).includes(category)).map((d) => {
      const { on, who } = readingDay(rows, d, person, date)!;
      // A rule for the pay period may be read on a day at an earlier site.
      if (!maySee(who.siteId)) return { key: d.key, on, hidden: true, value: null, from: null, above: [] };
      const [first, ...above] = rulesFor(rows, d.key, who, on).map(from);
      const start = startValue(d, category);
      return { key: d.key, on, hidden: false, value: first?.value ?? start, from: first ?? null, above: first ? [...above, { scope: null, place: 'Starting value', category: null, value: start }] : [] };
    }),
  };
}
