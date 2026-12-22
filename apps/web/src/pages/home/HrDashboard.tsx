import { useQuery } from '@tanstack/react-query';
import type { DashboardSheet, DashboardSite, HrDashboard as Board } from '@wfp/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { Badge, ErrorText } from '@/components/ui';
import { get } from '@/lib/api';
import { useFormat } from '@/lib/format';

type Tone = 'ok' | 'warn' | 'danger' | 'neutral';
const STATE: Record<DashboardSheet['state'], string> = {
  done: 'Sent', none: '', new: 'Not started', draft: 'Draft', reopened: 'Reopened', waiting: 'Waits for HR', people: 'Not everyone marked',
};
/** What the sheet of one kind says on the site row: nothing when nobody is to be marked. */
export function sheetWord(s: DashboardSheet): { text: string; tone: Tone } | null {
  if (s.state === 'none') return null;
  if (s.state === 'done') return { text: STATE.done, tone: 'ok' };
  return { text: s.overdue ? `${STATE[s.state]}, late` : STATE[s.state], tone: s.overdue ? 'danger' : 'warn' };
}
/** The things that wait at a site, in words; empty when nothing does. */
export function issuesOf(s: Pick<DashboardSite, 'issues' | 'kind' | 'timekeepers'>): string[] {
  const n = (k: number, one: string, many: string) => (k ? [k === 1 ? `1 ${one}` : `${k} ${many}`] : []);
  return [
    ...(s.kind === 'site' && !s.timekeepers.length ? ['No timekeeper'] : []),
    ...n(s.issues.overdue, 'late sheet', 'late sheets'),
    ...n(s.issues.corrections, 'correction', 'corrections'),
    ...n(s.issues.overtime, 'overtime to approve', 'overtime to approve'),
    ...n(s.issues.medical, 'medical leave', 'medical leaves'),
  ];
}

/**
 * Home for HR: one day at the sites the reader may see. Counts, sheets still due, what waits for a decision, the cost of the day
 * (an ESTIMATE, like Reports → Daily Cost) and payroll from payroll runs. A site's row opens its attendance of that day.
 * readOnly (Management): the same, without the lines that lead to decisions.
 */
export function HrDashboard({ readOnly = false }: { readOnly?: boolean }) {
  const fmt = useFormat();
  const today = fmt.today();
  const [date, setDate] = useState(today);
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['reports', 'dashboard', date], queryFn: () => get<Board>(`/api/v1/reports/dashboard?date=${date}`) });
  const d = q.data;
  const isToday = date === today;

  return (
    <section className="hr-board" aria-label="HR dashboard">
      <div className="home-row">
        <h2>{isToday ? 'Today at your sites' : `At your sites on ${fmt.date(date)}`}</h2>
        <label className="board-date"><span className="muted small">Day</span>
          <input type="date" value={date} max={today} onChange={(e) => e.target.value && e.target.value <= today && setDate(e.target.value)} />
        </label>
      </div>
      {q.error ? <ErrorText error={q.error} /> : !d ? <p className="muted">Loading…</p> : <>
        <dl className="month-sums">
          <div><dt>Projects</dt><dd>{d.counts.projects}</dd></div>
          <div><dt>Sites</dt><dd>{d.counts.sites}</dd></div>
          <div><dt>Labor</dt><dd>{d.counts.labor}</dd></div>
          <div><dt>Staff</dt><dd>{d.counts.staff}</dd></div>
          <div><dt>Present</dt><dd>{d.counts.present}</dd></div>
          <div><dt>Absent</dt><dd>{d.counts.absent}</dd></div>
          <div><dt>On leave</dt><dd>{d.counts.leave}</dd></div>
          <div><dt>Sheets not sent</dt><dd>{d.counts.sheetsDue}{d.counts.sheetsOverdue > 0 && <span className="signal-note small"> {d.counts.sheetsOverdue} late</span>}</dd></div>
        </dl>

        {!readOnly && <Waiting d={d} />}

        <div className="board-panels">
          <div className="panel">
            <h2>Cost of the day <Badge>Estimate</Badge></h2>
            <dl className="month-sums">
              <div><dt>Labor</dt><dd>{fmt.money(d.cost.labor)}</dd></div>
              <div><dt>Staff</dt><dd>{fmt.money(d.cost.staff)}</dd></div>
              <div><dt>Overtime</dt><dd>{fmt.money(d.cost.overtime)}</dd></div>
              <div><dt>Day</dt><dd><strong>{fmt.money(d.cost.total)}</strong></dd></div>
              <div><dt>Month so far</dt><dd>{fmt.money(d.cost.monthTotal)}</dd></div>
              <div><dt>Overtime this month</dt><dd>{fmt.money(d.cost.monthOvertime)}</dd></div>
            </dl>
            <p className="muted small">From the attendance entered. It is not payroll. <Link to={`/reports/daily-cost?from=${date.slice(0, 8)}01&to=${date}`}>Daily Cost</Link></p>
          </div>
          {d.payroll && (
            <div className="panel">
              <h2>Payroll</h2>
              <dl className="month-sums">
                {d.payroll.labor && <div><dt>Labor {fmt.date(d.payroll.labor.from)} to {fmt.date(d.payroll.labor.to)}</dt><dd>{fmt.money(d.payroll.labor.net)}</dd>
                  <dd className="note">{done(d.payroll.labor)}</dd></div>}
                {d.payroll.staff && <div><dt>Staff {fmt.date(d.payroll.staff.from)} to {fmt.date(d.payroll.staff.to)}</dt><dd>{fmt.money(d.payroll.staff.net)}</dd>
                  <dd className="note">{done(d.payroll.staff)}</dd></div>}
                <div><dt>Finalized, not yet paid</dt><dd>{fmt.money(d.payroll.payable)}</dd></div>
                <div><dt>Paid this month</dt><dd>{fmt.money(d.payroll.paidThisMonth)}</dd></div>
              </dl>
              <p className="muted small">From payroll only. <Link to="/payroll/history?tab=sites&category=all">Payroll History</Link></p>
            </div>
          )}
        </div>

        <div className="panel">
          <h2>Sites</h2>
          {!d.sites.length ? <p className="muted">No sites to show.</p> : (
            <div className="table-wrap table-scroll">
              <table className="grid phone-cards phone-list board-sites">
                <thead><tr><th>Site</th><th>Timekeeper</th><th className="num">People</th><th className="num">Labor present</th><th className="num">Staff present</th>
                  <th className="num">Absent</th><th>Attendance</th><th className="num">Cost</th><th>Waiting</th></tr></thead>
                <tbody>{d.sites.map((s) => {
                  const open = () => navigate(`/attendance/daily?site=${s.id}&date=${d.date}`);
                  const issues = issuesOf(s);
                  const labor = sheetWord(s.sheets.labor), staff = sheetWord(s.sheets.staff);
                  return (
                    <tr key={s.id} className="clickable" onClick={open}>
                      <td className="card-title"><Link to={`/attendance/daily?site=${s.id}&date=${d.date}`} className="cell-main" onClick={(e) => e.stopPropagation()}>{s.name}</Link>
                        <div className="cell-sub"><span className="code">{s.code}</span> · {s.kind === 'head_office' ? 'Head Office' : s.project?.name ?? 'No project'}</div></td>
                      <td data-label="Timekeeper" className={s.timekeepers.length ? undefined : 'muted'}>{s.timekeepers.join(', ') || 'None'}</td>
                      <td data-label="People" className="num">{s.manpower.labor + s.manpower.staff}</td>
                      <td data-label="Labor present" className="num">{s.manpower.labor ? `${s.present.labor} of ${s.manpower.labor}` : ''}</td>
                      <td data-label="Staff present" className="num">{s.manpower.staff ? `${s.present.staff} of ${s.manpower.staff}` : ''}</td>
                      <td data-label="Absent" className="num">{s.absent || ''}</td>
                      <td data-label="Attendance"><span className="sheet-states">
                        {labor && <Badge tone={labor.tone}>Labor: {labor.text}</Badge>}
                        {staff && <Badge tone={staff.tone}>Staff: {staff.text}</Badge>}
                      </span></td>
                      <td data-label="Cost" className="num nowrap">{fmt.money(s.cost)}</td>
                      <td data-label="Waiting" className="card-wide">{issues.length ? <span className="signal-note"><Icon name="CircleAlert" size={14} />{issues.join(', ')}</span> : <span className="muted">Nothing</span>}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          )}
        </div>
      </>}
    </section>
  );
}

const done = (p: { runs: number; done: number }) => (!p.runs ? 'No payroll made yet' : p.done === p.runs ? (p.runs === 1 ? 'Finalized' : `${p.runs} payrolls finalized`) : `${p.done} of ${p.runs} finalized`);

/** Links to what waits for a decision; nothing shows when nothing waits. */
function Waiting({ d }: { d: Board }) {
  const c = d.counts;
  const items: [number, string, string, string][] = [
    [c.corrections, '/attendance/corrections', 'Pencil', c.corrections === 1 ? '1 correction waits' : `${c.corrections} corrections wait`],
    [c.overtime, '/attendance/overtime', 'ClockPlus', c.overtime === 1 ? '1 overtime entry to approve' : `${c.overtime} overtime entries to approve`],
    [c.medical, '/medical-leave', 'HeartPulse', c.medical === 1 ? '1 medical leave report waits' : `${c.medical} medical leave reports wait`],
    [c.payrollWaiting, '/payroll/approval', 'Banknote', c.payrollWaiting === 1 ? '1 payroll waits for approval' : `${c.payrollWaiting} payrolls wait for approval`],
  ];
  const show = items.filter(([n]) => n > 0);
  if (!show.length) return <p className="alert ok home-note"><span>Nothing waits for a decision.</span></p>;
  return <div className="board-waiting">{show.map(([, to, icon, text]) => (
    <Link key={to} to={to} className="alert warn home-note"><Icon name={icon} size={16} /><span>{text}</span><Icon name="ChevronRight" size={16} className="flip-rtl" /></Link>
  ))}</div>;
}
