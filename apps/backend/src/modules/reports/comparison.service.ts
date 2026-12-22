import { can, COMPARE_MAX_MONTHS, fromCents, monthsBetween, toCents, type ComparisonRow, type MonthSum, type SiteComparison } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan } from '../../services/access';
import { badRequest, notFound } from '../../utils/errors';
import { context } from '../employees/employees.service';
import { payrollSummary } from '../payroll/prints.service';

/**
 * Site comparison (Phase 9, Management): what finalized payroll cost at each site, month by month (by the month the pay period ends),
 * from the same sums as Payroll History → By site, so the two always agree. Days worked at a site count there; allowances, deductions
 * and the rest at the paying site. Cost = gross less deductions. Needs Reports and Payroll "View"; only sites with both are counted.
 */
export interface ComparisonQuery { from: string; to: string; siteId?: string; projectId?: string }

const lastDay = (month: string) => { const [y, m] = month.split('-').map(Number) as [number, number]; return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
interface Cents { labor: number; staff: number; overtime: number }
const zero = (): Cents => ({ labor: 0, staff: 0, overtime: 0 });
const money = (s: Cents): MonthSum => ({ labor: fromCents(s.labor), staff: fromCents(s.staff), overtime: fromCents(s.overtime), cost: fromCents(s.labor + s.staff) });
const plus = (a: Cents, b: Cents) => { a.labor += b.labor; a.staff += b.staff; a.overtime += b.overtime; };

export async function siteComparison(tx: Tx, ctx: AuthCtx, q: ComparisonQuery): Promise<SiteComparison> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'reports', 'view');
  assertCan(c.access, 'payroll', 'view');
  if (q.from > q.to) throw badRequest('The first month must not be after the last month.');
  const months = monthsBetween(q.from, q.to);
  if (months.length > COMPARE_MAX_MONTHS) throw badRequest(`Pick at most ${COMPARE_MAX_MONTHS} months at a time.`);
  const sites = await tx.site.findMany({ include: { project: true } });
  const visible = sites.filter((s) => can(c.access, 'reports', 'view', s.id) && can(c.access, 'payroll', 'view', s.id));
  if (q.siteId && !visible.some((s) => s.id === q.siteId)) throw notFound('That site was not found.');
  if (q.projectId && !visible.some((s) => s.projectId === q.projectId)) throw notFound('That project was not found.');
  const counted = new Map(visible.filter((s) => (!q.siteId || s.id === q.siteId) && (!q.projectId || s.projectId === q.projectId)).map((s) => [s.id, s]));

  const bySite = new Map<string, Cents[]>();
  const totals = months.map(zero);
  for (const [i, month] of months.entries()) {
    const sum = await payrollSummary(tx, ctx, { from: `${month}-01`, to: lastDay(month) });
    for (const r of sum.rows) {
      if (!counted.has(r.site.id)) continue;
      const cell = (bySite.get(r.site.id) ?? bySite.set(r.site.id, months.map(zero)).get(r.site.id)!)[i]!;
      const cost = toCents(r.gross) - toCents(r.deductions);
      const add: Cents = { labor: r.category === 'labor' ? cost : 0, staff: r.category === 'staff' ? cost : 0, overtime: toCents(r.overtime) };
      plus(cell, add); plus(totals[i]!, add);
    }
  }
  const rows: ComparisonRow[] = [...bySite.entries()].map(([siteId, cells]) => {
    const s = counted.get(siteId)!, all = zero();
    for (const x of cells) plus(all, x);
    return {
      project: s.project && { id: s.project.id, code: s.project.code, name: s.project.name },
      site: { id: s.id, code: s.code, name: s.name, kind: s.kind as 'head_office' | 'site' },
      months: cells.map(money), total: money(all),
    };
  }).sort((a, b) => (a.project?.code ?? '~').localeCompare(b.project?.code ?? '~') || a.site.code.localeCompare(b.site.code));
  const all = zero();
  for (const t of totals) plus(all, t);
  return { from: q.from, to: q.to, months, rows, totals: totals.map(money), total: money(all) };
}
