import { useQuery } from '@tanstack/react-query';
import { COMPARE_MAX_MONTHS, monthsBetween, type SiteComparison } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ComparisonTable, FIGURES, monthLabel, monthsBack, projectSums, type Figure } from '@/components/ComparisonTable';
import { ReportPage } from '@/components/ReportPage';
import { Segmented } from '@/components/ui';
import { get } from '@/lib/api';
import { useFormat } from '@/lib/format';
import { useReport, useReportFilters } from '@/lib/reports';

interface Project { id: string; name: string }

/**
 * Reports → Site Comparison: what finalized payroll cost at each site, month by month (by the month each pay period ends), grouped by
 * project. Never an estimate. Opens on the last six months.
 */
export function SiteComparisonPage() {
  const fmt = useFormat();
  const f = useReportFilters();
  const figure = (f.param('figure') as Figure) || 'cost';
  const byProject = f.param('view') === 'projects';
  const projectId = f.param('project') ?? '';
  const [typed, setTyped] = useState('');
  useEffect(() => { if (!f.param('from')) f.set({ from: monthsBack(fmt.today(), 5), to: fmt.today() }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/api/v1/projects') });
  const from = f.from.slice(0, 7), to = f.to.slice(0, 7);
  const tooLong = from <= to && monthsBetween(from, to).length > COMPARE_MAX_MONTHS;
  const ok = !!f.param('from') && from <= to && !tooLong;
  const q = useReport<SiteComparison>('site-comparison', { from, to, siteId: f.siteId || undefined, projectId: projectId || undefined }, ok);
  const words = typed.trim().toLowerCase();
  const shown = q.data?.rows.filter((r) => !words || [r.site.name, r.site.code, r.project?.name ?? '', r.project?.code ?? ''].some((t) => t.toLowerCase().includes(words)));
  // The totals follow the rows that are shown.
  const sums = q.data && shown && (words ? projectSums(shown, q.data.months.length) : { months: q.data.totals, total: q.data.total });
  const data = q.data && shown && sums && { ...q.data, rows: shown, totals: sums.months, total: sums.total };
  const label = FIGURES.find((x) => x.value === figure)!.label;

  const excel = () => [
    ['Month', 'Project code', 'Project', 'Site code', 'Site', 'Labor', 'Staff', 'Overtime', 'Total'],
    ...(data?.rows ?? []).flatMap((r) => data!.months.map((m, i) => [monthLabel(m), r.project?.code ?? '', r.project?.name ?? '', r.site.code, r.site.name,
      r.months[i]!.labor, r.months[i]!.staff, r.months[i]!.overtime, r.months[i]!.cost])),
    ['Total', '', '', '', '', data?.total.labor ?? 0, data?.total.staff ?? 0, data?.total.overtime ?? 0, data?.total.cost ?? 0],
  ];

  return (
    <ReportPage report="site-comparison" rows={excel} search={[typed, setTyped]}
      loading={ok && q.isLoading} error={q.error} empty={ok && !!data && !data.rows.length}
      emptyText="No finalized payroll in these months. Payroll counts here once it is finalized."
      details={[projects.data?.find((p) => p.id === projectId)?.name, label, byProject ? 'By project' : 'By site', `${monthLabel(from)} to ${monthLabel(to)}`]}
      filters={<>
        {(projects.data?.length ?? 0) > 1 && !f.siteId && (
          <select aria-label="Project" value={projectId} onChange={(e) => f.set({ project: e.target.value || null })}>
            <option value="">All projects</option>
            {projects.data!.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <Segmented<Figure> label="Show" value={figure} onChange={(v) => f.set({ figure: v === 'cost' ? null : v })} options={FIGURES} />
        <Segmented<'sites' | 'projects'> label="Rows" value={byProject ? 'projects' : 'sites'} onChange={(v) => f.set({ view: v === 'sites' ? null : v })}
          options={[{ value: 'sites', label: 'Sites' }, { value: 'projects', label: 'Projects' }]} />
      </>}
      note={<>
        {tooLong && <div className="alert warn" role="status">Pick at most {COMPARE_MAX_MONTHS} months at a time.</div>}
        {f.from > f.to && <div className="alert warn" role="status">The first day must not be after the last day.</div>}
        <div className="alert ok" role="note"><span>
          <strong>From finalized payroll.</strong> Each month counts the payrolls whose pay period ends in it: pay less deductions, at the site worked.
          The same sums as <Link to="/payroll/history?tab=sites&category=all">Payroll History → By site</Link>. Whole months are counted.</span>
        </div>
      </>}>
      {data && <>
        <dl className="month-sums">
          <div><dt>Labor</dt><dd>{fmt.money(data.total.labor)}</dd></div>
          <div><dt>Staff</dt><dd>{fmt.money(data.total.staff)}</dd></div>
          <div><dt>Overtime</dt><dd>{fmt.money(data.total.overtime)}</dd></div>
          <div><dt>Total</dt><dd><strong>{fmt.money(data.total.cost)}</strong></dd></div>
        </dl>
        <div className="table-wrap table-scroll"><ComparisonTable data={data} figure={figure} byProject={byProject} /></div>
      </>}
    </ReportPage>
  );
}
