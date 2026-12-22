import { fromCents, toCents, type ComparisonRow, type MonthSum, type SiteComparison } from '@wfp/shared';
import { useFormat } from '@/lib/format';

export type Figure = keyof MonthSum;
export const FIGURES: { value: Figure; label: string }[] = [
  { value: 'cost', label: 'Total' }, { value: 'labor', label: 'Labor' }, { value: 'staff', label: 'Staff' }, { value: 'overtime', label: 'Overtime' },
];
/** "Mar 2026" for 2026-03, without shifting the month. */
export const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Adds rows of one project up, month by month; money in whole cents. */
export function projectSums(rows: ComparisonRow[], months: number): { months: MonthSum[]; total: MonthSum } {
  const add = (list: MonthSum[]): MonthSum => {
    const c = { labor: 0, staff: 0, overtime: 0, cost: 0 };
    for (const m of list) { c.labor += toCents(m.labor); c.staff += toCents(m.staff); c.overtime += toCents(m.overtime); c.cost += toCents(m.cost); }
    return { labor: fromCents(c.labor), staff: fromCents(c.staff), overtime: fromCents(c.overtime), cost: fromCents(c.cost) };
  };
  return { months: Array.from({ length: months }, (_, i) => add(rows.map((r) => r.months[i]!))), total: add(rows.map((r) => r.total)) };
}

/**
 * Finalized payroll per site and month (Site Comparison report and the Management Home): a column a month, sites grouped by project
 * with a line for each project, or one line per project. Shows one figure at a time.
 */
export function ComparisonTable({ data, figure, byProject = false }: { data: SiteComparison; figure: Figure; byProject?: boolean }) {
  const fmt = useFormat();
  const groups = [...new Map(data.rows.map((r) => [r.project?.id ?? '', r.project])).entries()];
  const cells = (months: MonthSum[], total: MonthSum, strong = false) => <>
    {months.map((m, i) => <td key={data.months[i]} data-label={monthLabel(data.months[i]!)} className="num nowrap">{m[figure] ? fmt.money(m[figure]) : <span className="muted">–</span>}</td>)}
    <td data-label="Total" className="num nowrap">{strong ? <strong>{fmt.money(total[figure])}</strong> : fmt.money(total[figure])}</td>
  </>;
  return (
    <table className="grid phone-cards phone-list compare">
      <thead><tr><th>{byProject ? 'Project' : 'Site'}</th>{data.months.map((m) => <th key={m} className="num">{monthLabel(m)}</th>)}<th className="num">Total</th></tr></thead>
      {byProject ? (
        <tbody>{groups.map(([key, project]) => {
          const s = projectSums(data.rows.filter((r) => (r.project?.id ?? '') === key), data.months.length);
          return <tr key={key}><td className="card-title"><span className="cell-main">{project?.name ?? 'No project'}</span>{project && <div className="cell-sub"><span className="code">{project.code}</span></div>}</td>{cells(s.months, s.total, true)}</tr>;
        })}</tbody>
      ) : groups.map(([key, project]) => {
        const mine = data.rows.filter((r) => (r.project?.id ?? '') === key), s = projectSums(mine, data.months.length);
        return <tbody key={key}>
          {mine.map((r) => <tr key={r.site.id}>
            <td className="card-title"><span className="cell-main">{r.site.name}</span>
              <div className="cell-sub"><span className="code">{r.site.code}</span> · {r.site.kind === 'head_office' ? 'Head Office' : project?.name ?? 'No project'}</div></td>
            {cells(r.months, r.total)}
          </tr>)}
          {groups.length > 1 && mine.length > 1 && <tr className="subtotal"><th scope="row">{project ? project.name : 'No project'}</th>{cells(s.months, s.total, true)}</tr>}
        </tbody>;
      })}
      <tfoot><tr><th scope="row">Total</th>{cells(data.totals, data.total, true)}</tr></tfoot>
    </table>
  );
}
/** The first day of the month n months before the month of a day. */
export function monthsBack(today: string, n: number): string {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 - n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}
