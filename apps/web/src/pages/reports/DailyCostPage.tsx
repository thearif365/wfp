import { useQuery } from '@tanstack/react-query';
import { COST_MAX_DAYS, daysFrom, fromCents, toCents, type CostRow, type DailyCost, type EmployeeCategory } from '@wfp/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ReportPage } from '@/components/ReportPage';
import { Segmented } from '@/components/ui';
import { get } from '@/lib/api';
import { useFormat } from '@/lib/format';
import { useReport, useReportFilters } from '@/lib/reports';

interface Project { id: string; name: string }
type View = 'sites' | 'days';
type Which = EmployeeCategory | 'all';
interface Sums { present: number; half: number; absent: number; leave: number; overtimeHours: number; basic: number; overtime: number; cost: number }
/** Adds rows up; money in whole cents. */
function sum(rows: CostRow[]): Sums {
  const t = { present: 0, half: 0, absent: 0, leave: 0, overtimeHours: 0, basic: 0, overtime: 0, cost: 0 };
  for (const r of rows) {
    t.present += r.present; t.half += r.half; t.absent += r.absent; t.leave += r.leave; t.overtimeHours += r.overtimeHours;
    t.basic += toCents(r.basic); t.overtime += toCents(r.overtime); t.cost += toCents(r.cost);
  }
  return { ...t, overtimeHours: Math.round(t.overtimeHours * 100) / 100, basic: fromCents(t.basic), overtime: fromCents(t.overtime), cost: fromCents(t.cost) };
}
const KIND: Record<EmployeeCategory, string> = { labor: 'Labor', staff: 'Staff' };

/**
 * Reports → Daily Cost: what each day of attendance costs, an ESTIMATE (rules cost.days and cost.overtime), per site and project or
 * per day. It says so on screen and on paper, and is never added to payroll totals.
 */
export function DailyCostPage() {
  const fmt = useFormat();
  const f = useReportFilters();
  const view: View = f.param('view') === 'days' ? 'days' : 'sites';
  const which: Which = (f.param('category') as Which) || 'all';
  const projectId = f.param('project') ?? '';
  const [typed, setTyped] = useState('');
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/api/v1/projects') });
  const tooLong = f.from <= f.to && daysFrom(f.from, f.to) + 1 > COST_MAX_DAYS;
  const ok = !!f.from && !!f.to && f.from <= f.to && !tooLong;
  const data = useReport<DailyCost>('daily-cost', { from: f.from, to: f.to, siteId: f.siteId || undefined, projectId: projectId || undefined }, ok);
  const words = typed.trim().toLowerCase();
  const rows = (data.data?.rows ?? []).filter((r) => (which === 'all' || r.category === which)
    && (!words || [r.site.name, r.site.code, r.project?.name ?? '', r.project?.code ?? ''].some((t) => t.toLowerCase().includes(words))));
  const one = f.from === f.to;
  const t = sum(rows), labor = sum(rows.filter((r) => r.category === 'labor')), staff = sum(rows.filter((r) => r.category === 'staff'));
  const n = (x: number) => String(Math.round(x * 100) / 100);
  const head = ['Present', 'Half day', 'Absent', 'On leave', 'OT hours', 'Pay', 'Overtime', 'Cost'];
  const cells = (s: Sums) => <>
    <td data-label="Present" className="num">{s.present}</td><td data-label="Half day" className="num">{s.half || ''}</td>
    <td data-label="Absent" className="num">{s.absent || ''}</td><td data-label="On leave" className="num">{s.leave || ''}</td>
    <td data-label="OT hours" className="num">{s.overtimeHours ? n(s.overtimeHours) : ''}</td>
    <td data-label="Pay" className="num nowrap">{fmt.money(s.basic)}</td><td data-label="Overtime" className="num nowrap">{fmt.money(s.overtime)}</td>
    <td data-label="Cost" className="num nowrap"><strong>{fmt.money(s.cost)}</strong></td>
  </>;

  // By site: each site and payroll kind over the dates, grouped by project. By day: each date, labor and staff.
  const bySite = [...new Map(rows.map((r) => [`${r.site.id} ${r.category}`, r])).values()]
    .sort((a, b) => (a.project?.code ?? '').localeCompare(b.project?.code ?? '') || a.site.code.localeCompare(b.site.code) || a.category.localeCompare(b.category));
  const groups = [...new Map(bySite.map((r) => [r.project?.id ?? '', r.project])).entries()];
  const dates = [...new Set(rows.map((r) => r.date))].sort();

  const excel = () => [
    ['Date', 'Project code', 'Project', 'Site code', 'Site', 'Category', 'Present', 'Half day', 'Absent', 'On leave', 'Overtime hours', 'Pay', 'Overtime', 'Cost'],
    ...rows.map((r) => [fmt.date(r.date), r.project?.code ?? '', r.project?.name ?? '', r.site.code, r.site.name, KIND[r.category], r.present, r.half, r.absent, r.leave, r.overtimeHours, r.basic, r.overtime, r.cost]),
    ['', '', 'Total, an estimate', '', '', which === 'all' ? 'Labor and staff' : KIND[which], t.present, t.half, t.absent, t.leave, t.overtimeHours, t.basic, t.overtime, t.cost],
  ];

  return (
    <ReportPage report="daily-cost" rows={excel} search={[typed, setTyped]}
      loading={ok && data.isLoading} error={data.error} empty={ok && !!data.data && !rows.length}
      emptyText="No attendance in these dates. The cost comes from the attendance entered."
      details={[projects.data?.find((p) => p.id === projectId)?.name, which === 'all' ? 'Labor and staff' : KIND[which], 'Estimate']}
      filters={<>
        {(projects.data?.length ?? 0) > 1 && !f.siteId && (
          <select aria-label="Project" value={projectId} onChange={(e) => f.set({ project: e.target.value || null })}>
            <option value="">All projects</option>
            {projects.data!.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <Segmented<Which> label="People" value={which} onChange={(c) => f.set({ category: c === 'all' ? null : c })}
          options={[{ value: 'all', label: 'All' }, { value: 'labor', label: 'Labor' }, { value: 'staff', label: 'Staff' }]} />
        <Segmented<View> label="Show" value={view} onChange={(v) => f.set({ view: v === 'sites' ? null : v })}
          options={[{ value: 'sites', label: 'By site' }, { value: 'days', label: 'By day' }]} />
      </>}
      note={<>
        {tooLong && <div className="alert warn" role="status">Pick at most {COST_MAX_DAYS} days at a time.</div>}
        {f.from > f.to && <div className="alert warn" role="status">The first day must not be after the last day.</div>}
        <div className="alert ok" role="note"><span>
          <strong>An estimate.</strong> Each day costs what payroll would pay for it at that day's wage or salary, with approved overtime, at the site worked.
          It is not added to payroll: finalized payroll is what was really paid (<Link to="/payroll/history?tab=sites&category=all">Payroll History</Link>).</span>
        </div>
      </>}>
      <dl className="month-sums">
        <div><dt>{one ? 'Labor present' : 'Labor days present'}</dt><dd>{labor.present + labor.half}</dd></div>
        <div><dt>{one ? 'Staff present' : 'Staff days present'}</dt><dd>{staff.present + staff.half}</dd></div>
        <div><dt>{one ? 'Absent' : 'Days absent'}</dt><dd>{t.absent}</dd></div>
        <div><dt>Overtime hours</dt><dd>{n(t.overtimeHours)}</dd></div>
        <div><dt>Labor pay</dt><dd>{fmt.money(labor.basic)}</dd></div>
        <div><dt>Overtime</dt><dd>{fmt.money(t.overtime)}</dd></div>
        <div><dt>Staff pay</dt><dd>{fmt.money(staff.basic)}</dd></div>
        <div><dt>Estimated cost</dt><dd><strong>{fmt.money(t.cost)}</strong></dd></div>
      </dl>
      <div className="table-wrap table-scroll">
        {view === 'sites' ? (
          <table className="grid phone-cards phone-list">
            <thead><tr><th>Site</th>{head.map((h) => <th key={h} className="num">{h}</th>)}</tr></thead>
            {groups.map(([key, project]) => {
              const mine = rows.filter((r) => (r.project?.id ?? '') === key);
              const lines = bySite.filter((r) => (r.project?.id ?? '') === key);
              return <tbody key={key}>
                {lines.map((l) => <tr key={`${l.site.id} ${l.category}`}>
                  <td className="card-title"><span className="cell-main">{l.site.name}</span>
                    <div className="cell-sub"><span className="code">{l.site.code}</span>{project && <> · {project.name}</>} · {KIND[l.category]}</div></td>
                  {cells(sum(mine.filter((r) => r.site.id === l.site.id && r.category === l.category)))}
                </tr>)}
                {(groups.length > 1 || lines.length > 1) && <tr className="subtotal"><th scope="row">{project ? project.name : 'No project'}</th>{cells(sum(mine))}</tr>}
              </tbody>;
            })}
            <tfoot><tr><th scope="row">Total, an estimate</th>{cells(t)}</tr></tfoot>
          </table>
        ) : (
          <table className="grid phone-cards phone-list">
            <thead><tr><th>Day</th>{head.map((h) => <th key={h} className="num">{h}</th>)}<th className="num">Labor</th><th className="num">Staff</th></tr></thead>
            <tbody>{dates.map((d) => {
              const mine = rows.filter((r) => r.date === d);
              return <tr key={d}><td className="card-title nowrap"><span className="cell-main">{fmt.date(d)}</span></td>{cells(sum(mine))}
                <td data-label="Labor" className="num nowrap">{fmt.money(sum(mine.filter((r) => r.category === 'labor')).cost)}</td>
                <td data-label="Staff" className="num nowrap">{fmt.money(sum(mine.filter((r) => r.category === 'staff')).cost)}</td></tr>;
            })}</tbody>
            <tfoot><tr><th scope="row">Total, an estimate</th>{cells(t)}<td className="num nowrap">{fmt.money(labor.cost)}</td><td className="num nowrap">{fmt.money(staff.cost)}</td></tr></tfoot>
          </table>
        )}
      </div>
    </ReportPage>
  );
}
