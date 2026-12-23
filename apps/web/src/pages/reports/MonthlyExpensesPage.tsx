import { useQuery } from '@tanstack/react-query';
import { COMPARE_MAX_MONTHS, monthsBetween, type SiteComparison } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { monthLabel, monthsBack } from '@/components/ComparisonTable';
import { ReportPage } from '@/components/ReportPage';
import { get } from '@/lib/api';
import { useFormat } from '@/lib/format';
import { useReport, useReportFilters } from '@/lib/reports';

interface Project { id: string; name: string }

/**
 * Reports → Monthly Workforce Expenses: finalized payroll month by month (labor, staff salaries, overtime, the company total), from the
 * same sums as Site Comparison. Covers "Staff Salary Expenses" and "Total Company Payroll". Opens on the last twelve months.
 */
export function MonthlyExpensesPage() {
  const fmt = useFormat();
  const f = useReportFilters();
  const projectId = f.param('project') ?? '';
  const [typed, setTyped] = useState('');
  useEffect(() => { if (!f.param('from')) f.set({ from: monthsBack(fmt.today(), 11), to: fmt.today() }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/api/v1/projects') });
  const from = f.from.slice(0, 7), to = f.to.slice(0, 7);
  const tooLong = from <= to && monthsBetween(from, to).length > COMPARE_MAX_MONTHS;
  const ok = !!f.param('from') && from <= to && !tooLong;
  const q = useReport<SiteComparison>('site-comparison', { from, to, siteId: f.siteId || undefined, projectId: projectId || undefined }, ok);
  const d = q.data;
  const months = (d?.months ?? []).map((m, i) => ({ m, ...d!.totals[i]! })).filter((x) => !typed.trim() || monthLabel(x.m).toLowerCase().includes(typed.trim().toLowerCase()));
  const share = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '');

  const excel = () => [
    ['Month', 'Labor', 'Staff', 'Overtime', 'Total'],
    ...months.map((x) => [monthLabel(x.m), x.labor, x.staff, x.overtime, x.cost]),
    ['Total', d?.total.labor ?? 0, d?.total.staff ?? 0, d?.total.overtime ?? 0, d?.total.cost ?? 0],
  ];

  return (
    <ReportPage report="monthly-expenses" rows={excel} search={[typed, setTyped]}
      loading={ok && q.isLoading} error={q.error} empty={ok && !!d && !d.total.cost}
      emptyText="No finalized payroll in these months. Payroll counts here once it is finalized."
      details={[projects.data?.find((p) => p.id === projectId)?.name, `${monthLabel(from)} to ${monthLabel(to)}`]}
      filters={(projects.data?.length ?? 0) > 1 && !f.siteId ? (
        <select aria-label="Project" value={projectId} onChange={(e) => f.set({ project: e.target.value || null })}>
          <option value="">All projects</option>
          {projects.data!.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      ) : undefined}
      note={<>
        {tooLong && <div className="alert warn" role="status">Pick at most {COMPARE_MAX_MONTHS} months at a time.</div>}
        <div className="alert ok" role="note"><span>
          <strong>From finalized payroll.</strong> Each month counts the payrolls whose pay period ends in it: pay less deductions. Whole months are counted.
          Per site: <Link to={`/reports/site-comparison?from=${f.from}&to=${f.to}`}>Site Comparison</Link>.</span>
        </div>
      </>}>
      {d && <>
        <dl className="month-sums">
          <div><dt>Labor</dt><dd>{fmt.money(d.total.labor)}</dd></div>
          <div><dt>Staff salaries</dt><dd>{fmt.money(d.total.staff)}</dd></div>
          <div><dt>Overtime</dt><dd>{fmt.money(d.total.overtime)}</dd></div>
          <div><dt>Company total</dt><dd><strong>{fmt.money(d.total.cost)}</strong></dd></div>
        </dl>
        <div className="table-wrap table-scroll">
          <table className="grid phone-cards phone-list">
            <thead><tr><th>Month</th><th className="num">Labor</th><th className="num">Staff</th><th className="num">Overtime</th><th className="num">Total</th><th className="num">Labor share</th></tr></thead>
            <tbody>{months.map((x) => <tr key={x.m}>
              <td className="card-title"><span className="cell-main">{monthLabel(x.m)}</span></td>
              <td data-label="Labor" className="num nowrap">{fmt.money(x.labor)}</td>
              <td data-label="Staff" className="num nowrap">{fmt.money(x.staff)}</td>
              <td data-label="Overtime" className="num nowrap">{fmt.money(x.overtime)}</td>
              <td data-label="Total" className="num nowrap"><strong>{fmt.money(x.cost)}</strong></td>
              <td data-label="Labor share" className="num">{share(x.labor, x.cost)}</td>
            </tr>)}</tbody>
            <tfoot><tr><th scope="row">Total</th><td className="num nowrap">{fmt.money(d.total.labor)}</td><td className="num nowrap">{fmt.money(d.total.staff)}</td>
              <td className="num nowrap">{fmt.money(d.total.overtime)}</td><td className="num nowrap">{fmt.money(d.total.cost)}</td><td className="num">{share(d.total.labor, d.total.cost)}</td></tr></tfoot>
          </table>
        </div>
      </>}
    </ReportPage>
  );
}
