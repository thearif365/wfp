import { useQuery } from '@tanstack/react-query';
import { daysFrom, LINES_MAX_DAYS, type EmployeeCategory } from '@wfp/shared';
import { Icon } from '@/components/Icon';
import { Segmented } from '@/components/ui';
import { get } from '@/lib/api';
import { useReportFilters } from '@/lib/reports';

interface Project { id: string; name: string }
type Which = EmployeeCategory | 'all';
export const KIND: Record<EmployeeCategory, string> = { labor: 'Labor', staff: 'Staff' };

/**
 * The filters every report of lines shares, kept in the address: dates and site (useReportFilters), project, labor or staff, and one
 * person (?employee=&name=, set by clicking a name in the report).
 */
export function useLineFilters() {
  const f = useReportFilters();
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/api/v1/projects') });
  const projectId = f.param('project') ?? '';
  const which: Which = (f.param('category') as Which) || 'all';
  const employeeId = f.param('employee') ?? '', name = f.param('name') ?? '';
  const tooLong = f.from <= f.to && daysFrom(f.from, f.to) + 1 > LINES_MAX_DAYS;
  const ok = !!f.from && !!f.to && f.from <= f.to && !tooLong;
  const query = { from: f.from, to: f.to, siteId: f.siteId || undefined, projectId: projectId || undefined, category: which === 'all' ? undefined : which, employeeId: employeeId || undefined };
  const projectName = projects.data?.find((p) => p.id === projectId)?.name;
  const pick = (id: string, who: string) => f.set({ employee: id, name: who });

  const ui = <>
    {(projects.data?.length ?? 0) > 1 && !f.siteId && (
      <select aria-label="Project" value={projectId} onChange={(e) => f.set({ project: e.target.value || null })}>
        <option value="">All projects</option>
        {projects.data!.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    )}
    <Segmented<Which> label="People" value={which} onChange={(c) => f.set({ category: c === 'all' ? null : c })}
      options={[{ value: 'all', label: 'All' }, { value: 'labor', label: 'Labor' }, { value: 'staff', label: 'Staff' }]} />
    {employeeId && (
      <button type="button" className="btn ghost person-filter" onClick={() => f.set({ employee: null, name: null })} aria-label={`Show everyone, not only ${name}`}>
        <Icon name="UserRound" size={16} /><span>Only {name || 'one person'}</span><Icon name="X" size={14} />
      </button>
    )}
  </>;
  const notes = <>
    {tooLong && <div className="alert warn" role="status">Pick at most {LINES_MAX_DAYS} days at a time.</div>}
    {f.from > f.to && <div className="alert warn" role="status">The first day must not be after the last day.</div>}
  </>;
  return { f, ok, query, ui, notes, pick, details: [projectName, which === 'all' ? null : KIND[which], employeeId ? name : null] };
}

/** A person's name that narrows the report to them. */
export function PersonLink({ id, name, number, onPick }: { id: string; name: string; number: string; onPick: (id: string, name: string) => void }) {
  return <>
    <button type="button" className="link cell-main" onClick={() => onPick(id, name)} title={`Only ${name}`}>{name}</button>
    <div className="cell-sub"><span className="code">{number}</span></div>
  </>;
}
