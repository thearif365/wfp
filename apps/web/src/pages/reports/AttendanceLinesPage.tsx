import type { AttendanceLine, AttendanceLineKind, AttendanceLines } from '@wfp/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ReportPage } from '@/components/ReportPage';
import { Badge, Segmented } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useReport } from '@/lib/reports';
import { KIND, PersonLink, useLineFilters } from './LineFilters';

const SHEET: Record<string, string> = { draft: 'Draft', submitted: 'Sent', frozen: 'Locked', reopened: 'Reopened', waiting: 'Waits for HR' };
const OT: Record<string, { text: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' }> = {
  approved: { text: 'Approved', tone: 'ok' }, pending: { text: 'Waits', tone: 'warn' }, refused: { text: 'Refused', tone: 'danger' }, none: { text: 'Paid as entered', tone: 'neutral' },
};
const hrs = (n: number) => String(Math.round(n * 100) / 100);

/** Adds the lines up per person: days absent, or overtime hours by state. */
export function perPerson(rows: AttendanceLine[]) {
  const m = new Map<string, { employee: AttendanceLine['employee']; site: AttendanceLine['site']; category: AttendanceLine['category']; days: number; hours: number; approved: number; waiting: number; refused: number }>();
  for (const r of rows) {
    const p = m.get(r.employee.id) ?? m.set(r.employee.id, { employee: r.employee, site: r.site, category: r.category, days: 0, hours: 0, approved: 0, waiting: 0, refused: 0 }).get(r.employee.id)!;
    p.days += 1; p.hours += r.overtime;
    if (r.overtimeStatus === 'approved' || r.overtimeStatus === 'none') p.approved += r.overtime;
    else if (r.overtimeStatus === 'pending') p.waiting += r.overtime;
    else if (r.overtimeStatus === 'refused') p.refused += r.overtime;
  }
  return [...m.values()].sort((a, b) => b.days - a.days || a.employee.number.localeCompare(b.employee.number));
}

/**
 * Reports → Absent Employees (kind absent) and Overtime Register (kind overtime), from attendance: a line per day, or a line per person.
 * Clicking a name shows only that person; the date opens the site's sheet of that day.
 */
export function AttendanceLinesPage({ kind }: { kind: AttendanceLineKind }) {
  const fmt = useFormat();
  const l = useLineFilters();
  const [typed, setTyped] = useState('');
  const view = l.f.param('view') === 'people' ? 'people' : 'days';
  const q = useReport<AttendanceLines>(`attendance-lines/${kind}`, l.query, l.ok);
  const words = typed.trim().toLowerCase();
  const rows = (q.data?.rows ?? []).filter((r) => !words || [r.employee.name, r.employee.number, r.site.name, r.site.code, r.status.name].some((t) => t.toLowerCase().includes(words)));
  const people = perPerson(rows);
  const absent = kind === 'absent';
  const total = (k: 'hours' | 'approved' | 'waiting' | 'refused') => hrs(people.reduce((s, p) => s + p[k], 0));
  const sheetLink = (r: AttendanceLine) => `/attendance/daily?site=${r.site.id}&date=${r.date}&category=${r.category}`;

  const excel = () => view === 'people'
    ? [['Number', 'Name', 'Designation', 'Site code', 'Site', 'Category', ...(absent ? ['Days absent'] : ['Days', 'Overtime hours', 'Approved', 'Waiting', 'Refused'])],
      ...people.map((p) => [p.employee.number, p.employee.name, p.employee.designation, p.site.code, p.site.name, KIND[p.category], ...(absent ? [p.days] : [p.days, p.hours, p.approved, p.waiting, p.refused])])]
    : [['Date', 'Number', 'Name', 'Designation', 'Project', 'Site code', 'Site', 'Category', 'Mark', ...(absent ? [] : ['Hours', 'Overtime hours', 'Overtime', 'Decided by', 'Note']), 'Remarks', 'Sheet'],
      ...rows.map((r) => [fmt.date(r.date), r.employee.number, r.employee.name, r.employee.designation, r.project?.name ?? '', r.site.code, r.site.name, KIND[r.category], r.status.name,
        ...(absent ? [] : [r.hours, r.overtime, OT[r.overtimeStatus]?.text ?? r.overtimeStatus, r.decidedBy ?? '', r.note ?? '']), r.remarks ?? '', SHEET[r.sheet] ?? r.sheet])];

  return (
    <ReportPage report={absent ? 'absent' : 'overtime-register'} rows={excel} search={[typed, setTyped]}
      loading={l.ok && q.isLoading} error={q.error} empty={l.ok && !!q.data && !rows.length}
      emptyText={absent ? 'Nobody was marked absent in these dates.' : 'No overtime was entered in these dates.'}
      details={[...l.details, view === 'people' ? 'Per person' : 'Per day']}
      filters={<>{l.ui}<Segmented label="Show" value={view} onChange={(v) => l.f.set({ view: v === 'days' ? null : v })} options={[{ value: 'days', label: 'Per day' }, { value: 'people', label: 'Per person' }]} /></>}
      note={l.notes}>
      <dl className="month-sums">
        <div><dt>People</dt><dd>{people.length}</dd></div>
        {absent ? <div><dt>Days absent</dt><dd>{rows.length}</dd></div> : <>
          <div><dt>Overtime hours</dt><dd>{total('hours')}</dd></div>
          <div><dt>Approved</dt><dd>{total('approved')}</dd></div>
          <div><dt>Waiting</dt><dd>{total('waiting')}</dd></div>
          <div><dt>Refused</dt><dd>{total('refused')}</dd></div>
        </>}
      </dl>
      <div className="table-wrap table-scroll">
        {view === 'people' ? (
          <table className="grid phone-cards phone-list">
            <thead><tr><th>Person</th><th>Site</th>{absent ? <th className="num">Days absent</th> : <><th className="num">Days</th><th className="num">Hours</th><th className="num">Approved</th><th className="num">Waiting</th><th className="num">Refused</th></>}</tr></thead>
            <tbody>{people.map((p) => <tr key={p.employee.id}>
              <td className="card-title"><PersonLink {...p.employee} onPick={l.pick} /></td>
              <td data-label="Site">{p.site.name} <span className="muted small">· {KIND[p.category]}</span></td>
              {absent ? <td data-label="Days absent" className="num"><strong>{p.days}</strong></td> : <>
                <td data-label="Days" className="num">{p.days}</td><td data-label="Hours" className="num"><strong>{hrs(p.hours)}</strong></td>
                <td data-label="Approved" className="num">{p.approved ? hrs(p.approved) : ''}</td><td data-label="Waiting" className="num">{p.waiting ? hrs(p.waiting) : ''}</td>
                <td data-label="Refused" className="num">{p.refused ? hrs(p.refused) : ''}</td></>}
            </tr>)}</tbody>
          </table>
        ) : (
          <table className="grid phone-cards phone-list">
            <thead><tr><th>Date</th><th>Person</th><th>Site</th><th>Mark</th>{!absent && <><th className="num">Overtime</th><th>Overtime state</th></>}<th>Remarks</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={`${r.employee.id} ${r.date}`}>
              <td data-label="Date" className="nowrap"><Link to={sheetLink(r)}>{fmt.date(r.date)}</Link></td>
              <td className="card-title"><PersonLink {...r.employee} onPick={l.pick} /></td>
              <td data-label="Site">{r.site.name}<div className="cell-sub">{r.project?.name ?? ''}{r.project ? ' · ' : ''}{KIND[r.category]}</div></td>
              <td data-label="Mark">{r.status.name}{r.sheet !== 'submitted' && r.sheet !== 'frozen' && <div className="cell-sub">{SHEET[r.sheet] ?? r.sheet}</div>}</td>
              {!absent && <>
                <td data-label="Overtime" className="num">{hrs(r.overtime)} h</td>
                <td data-label="Overtime state"><Badge tone={OT[r.overtimeStatus]?.tone ?? 'neutral'}>{OT[r.overtimeStatus]?.text ?? r.overtimeStatus}</Badge>
                  {(r.decidedBy || r.note) && <div className="cell-sub">{[r.decidedBy && `by ${r.decidedBy}`, r.note].filter(Boolean).join(' · ')}</div>}</td>
              </>}
              <td data-label="Remarks" className={`card-hide-empty${r.remarks ? '' : ' muted'}`}>{r.remarks ?? ''}</td>
            </tr>)}</tbody>
          </table>
        )}
      </div>
    </ReportPage>
  );
}
