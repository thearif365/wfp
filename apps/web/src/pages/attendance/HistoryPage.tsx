import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { can, monthTotals, type MonthDay, type MonthPerson, type SheetRow } from '@wfp/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExportButtons, PrintHead, PrintOnly } from '@/components/PrintPage';
import { Badge, ListHeader, Pager, Segmented, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { countOf, countWords, dayCode, dayOvertime, DAYS, markWords, MONTH, monthName, SHEET_WORDS, sheetLink, weekdayOf, type DaysPage, type MonthPage } from '@/lib/attendance';
import { useAuth } from '@/lib/auth';
import { useFormat } from '@/lib/format';
import { useRegisterSites } from '@/lib/register';
import { useWholeList } from '@/lib/wholeList';
import { filterSite, useWorkSite } from '@/lib/workSite';
import { MonthPick } from './MonthPick';

const SUBTITLE = 'What was entered, day by day or a whole month by person.';

/** Attendance & Leave → Attendance History: the sheets of every day, or a month with one column per day. ?view=month keeps the choice. */
export function HistoryPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'month' ? 'month' : 'days';
  const pick = <Segmented label="Show" value={view} onChange={(v) => setParams(v === 'month' ? { view: v } : {}, { replace: true })} options={[{ value: 'days', label: 'Days' }, { value: 'month', label: 'Month' }]} />;
  return view === 'month' ? <MonthView pick={pick} /> : <DaysView pick={pick} />;
}

/** The sites to look back at, and the filter that the working site in the top bar may take over. */
function useSites() {
  const [work] = useWorkSite();
  const sites = useRegisterSites(true), list = sites.data?.sites ?? [];
  const [own, setOwn] = useState('');
  const scoped = filterSite(list, work), siteId = scoped || own;
  const box = !scoped && list.length > 1 && <select aria-label="Site" value={own} onChange={(e) => setOwn(e.target.value)}><option value="">All sites</option>{list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>;
  return { sites, siteId, box, name: list.find((s) => s.id === siteId)?.name, many: list.length > 1 };
}
function useTyped() {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);
  return { typed, setTyped, q };
}
function CategoryBox({ value, onChange, all }: { value: string; onChange: (v: string) => void; all?: boolean }) {
  return <select aria-label="Labor or staff" value={value} onChange={(e) => onChange(e.target.value)}>{all && <option value="">Labor and staff</option>}<option value="labor">Labor</option><option value="staff">Staff</option></select>;
}

// ---- Days ----

const STATES = { all: 'All sheets', frozen: 'Locked', submitted: 'Submitted, not locked', draft: 'Drafts', late: 'Submitted late', waiting: 'Waiting for approval' } as const;
type State = keyof typeof STATES;

function DaysView({ pick }: { pick: ReactNode }) {
  const fmt = useFormat();
  const s = useSites(), { typed, setTyped, q } = useTyped();
  const [state, setState] = useState<State>('all');
  const [category, setCategory] = useState('');
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const key = new URLSearchParams({ state, q, siteId: s.siteId, category, from, to }).toString();
  useEffect(() => setPage(1), [key]);
  const load = (p: number, size = '') => get<DaysPage>(`${DAYS}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['attendance', 'days', key, page], queryFn: () => load(page), enabled: !!s.sites.data, placeholderData: keepPreviousData });
  const { all, rows, pages, loadAll } = useWholeList<SheetRow>(key, data, load);
  const d = data.data;
  const dates = [from && `from ${fmt.date(from)}`, to && `to ${fmt.date(to)}`].filter(Boolean).join(' ');
  const excel = () => [
    ['Date', 'Day', 'Site', 'Labor or staff', 'State', 'Late', 'People', 'Present', 'Half day', 'Absent', 'On leave', 'Holiday', 'Overtime hours', 'Overtime not decided', 'Corrections', 'Submitted by', 'Submitted at'],
    ...rows.map((r) => [fmt.date(r.date), weekdayOf(r.date), r.site.name, r.category === 'labor' ? 'Labor' : 'Staff', SHEET_WORDS[r.state].text, r.late ? 'Yes' : '', r.people, countOf(r.counts, 'present'), countOf(r.counts, 'half'), countOf(r.counts, 'absent'),
      countOf(r.counts, 'paid_leave', 'unpaid_leave', 'medical'), countOf(r.counts, 'holiday'), r.overtime, r.overtimeWaiting, r.corrected, r.submittedBy ?? '', r.submittedAt ? fmt.dateTime(r.submittedAt) : '']),
  ];
  return (
    <div className="report-page">
      <ListHeader title="Attendance History" subtitle={SUBTITLE} search={typed} onSearch={setTyped} tools={<ExportButtons disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<>{pick}
          <select aria-label="State" value={state} onChange={(e) => setState(e.target.value as State)}>{(Object.keys(STATES) as State[]).map((x) => <option key={x} value={x}>{STATES[x]}</option>)}</select>
          {s.box}
          <CategoryBox value={category} onChange={setCategory} all />
          <label className="from-to">From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="from-to">To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        </>} />
      <PrintHead title="Attendance sheets" details={[STATES[state], s.name, category && (category === 'labor' ? 'Labor' : 'Staff'), dates, q && `Filter: ${q}`, !all && pages > 1 && `page ${page} of ${pages}`]} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list">
          <thead><tr><th>Date</th>{s.many && <th>Site</th>}<th>Who</th><th>Marks</th><th className="num">Overtime</th><th>Submitted by</th><th>State</th></tr></thead>
          <tbody>{rows.map((r) => {
            const w = SHEET_WORDS[r.state];
            return (
              <tr key={r.id}>
                <td className="card-title nowrap"><div className="cell-main"><Link to={sheetLink(r)}>{fmt.date(r.date)}</Link></div><div className="cell-sub">{weekdayOf(r.date)}</div></td>
                {s.many && <td data-label="Site">{r.site.name}</td>}
                <td data-label="Who">{r.category === 'labor' ? 'Labor' : 'Staff'}</td>
                <td data-label="Marks"><div>{countWords(r.counts)}</div>{r.corrected > 0 && <div className="cell-sub">{r.corrected} corrected</div>}</td>
                <td data-label="Overtime" className="num"><div>{r.overtime ? `${r.overtime} h` : ''}</div>{r.overtimeWaiting > 0 && <div className="cell-sub nowrap">{r.overtimeWaiting} h waits</div>}</td>
                <td data-label="Submitted by"><div>{r.submittedBy}</div>{r.submittedAt && <div className="cell-sub">{fmt.dateTime(r.submittedAt)}</div>}</td>
                <td data-label="State"><span><Badge tone={w.tone}>{w.text}</Badge>{r.late && <> <Badge tone="warn">Late</Badge></>}{r.approval === 'waiting' && <> <Badge tone="warn">Waits for approval</Badge></>}</span></td>
              </tr>
            );
          })}</tbody>
        </table>
        <TableState loading={data.isLoading || s.sites.isLoading} error={data.error ?? s.sites.error} empty={!!d && !d.rows.length} emptyText={state === 'all' && !q && !s.siteId && !category && !dates ? 'No attendance has been entered yet.' : 'No sheets match.'} />
      </div>
      {d && d.total > 0 && <Pager total={d.total} one="sheet" many="sheets" page={page} pages={all ? 1 : pages} onPage={setPage} />}
    </div>
  );
}

// ---- Month ----

function MonthView({ pick }: { pick: ReactNode }) {
  const fmt = useFormat();
  const { me } = useAuth();
  const s = useSites(), { typed, setTyped, q } = useTyped();
  const thisMonth = fmt.today().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [category, setCategory] = useState('labor');
  const [page, setPage] = useState(1);
  const key = new URLSearchParams({ month, category, q, siteId: s.siteId }).toString();
  useEffect(() => setPage(1), [key]);
  const load = (p: number, size = '') => get<MonthPage>(`${MONTH}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['attendance', 'month', key, page], queryFn: () => load(page), enabled: !!s.sites.data, placeholderData: keepPreviousData });
  const { all, rows, pages, loadAll } = useWholeList<MonthPerson>(key, data, load);
  const d = data.data, shownMonth = d?.month ?? month;
  const dates = (rows[0]?.days ?? []).map((_, i) => `${shownMonth}-${String(i + 1).padStart(2, '0')}`);
  const siteOf = (id: string) => d?.sites.find((x) => x.id === id)?.name ?? '';
  const codes = new Map(rows.flatMap((p) => p.days.flatMap((x) => (x?.mark ? [[x.mark.code, x.mark.name] as const] : []))));
  const legend = [...codes].map(([code, name]) => `${code} ${name}`).join(' · ');
  const people = !!me && can(me, 'employees');
  const excel = () => [
    ['Number', 'Name', 'Work', ...dates.map((x) => Number(x.slice(8))), 'Present', 'Half day', 'Absent', 'On leave', 'Holiday', 'Hours', 'Overtime approved', 'Overtime not decided'],
    ...rows.map((p) => { const t = monthTotals(p.days); return [p.number, p.name, p.designation, ...p.days.map((x) => [dayCode(x), dayOvertime(x)].filter(Boolean).join(' ')), t.present, t.half, t.absent, t.leave, t.holiday, t.hours, t.overtime, t.overtimeWaiting]; }),
  ];
  return (
    <div className="report-page wide-paper">
      <ListHeader title="Attendance History" subtitle={SUBTITLE} search={typed} onSearch={setTyped} tools={<ExportButtons disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<>{pick}<MonthPick month={month} last={thisMonth} onChange={setMonth} /><CategoryBox value={category} onChange={setCategory} />{s.box}</>} />
      <PrintHead title={`Attendance, ${category === 'labor' ? 'labor' : 'staff'}, ${monthName(shownMonth)}`} details={[s.name, q && `Filter: ${q}`, !all && pages > 1 && `page ${page} of ${pages}`]} />
      <div className="table-wrap table-scroll">
        {rows.length > 0 && <table className="grid month-grid">
          <thead><tr><th>Name</th>{dates.map((x) => <th key={x} className={x === d?.today ? 'today' : undefined} title={weekdayOf(x)}><div>{Number(x.slice(8))}</div><div className="cell-sub">{weekdayOf(x).slice(0, 2)}</div></th>)}
            <th className="num">Present</th><th className="num">Half</th><th className="num">Absent</th><th className="num">Leave</th><th className="num">Holiday</th><th className="num">Overtime</th></tr></thead>
          <tbody>{rows.map((p) => {
            const t = monthTotals(p.days);
            return (
              <tr key={p.id}>
                <td className="month-who"><div className="cell-main">{people ? <Link to={`/employees/person/${p.id}?tab=attendance`}>{p.name}</Link> : p.name}</div><div className="cell-sub">{p.number}</div></td>
                {p.days.map((x, i) => <Box key={i} day={x} date={dates[i]!} category={p.category} past={dates[i]! <= (d?.today ?? '')} site={x ? siteOf(x.siteId) : ''} title={`${fmt.date(dates[i]!)}, ${weekdayOf(dates[i]!)}`} />)}
                <td className="num">{t.present || ''}</td><td className="num">{t.half || ''}</td><td className="num">{t.absent || ''}</td><td className="num">{t.leave || ''}</td><td className="num">{t.holiday || ''}</td>
                <td className="num"><div>{t.overtime || ''}</div>{t.overtimeWaiting > 0 && <div className="cell-sub nowrap">+{t.overtimeWaiting} waits</div>}</td>
              </tr>
            );
          })}</tbody>
        </table>}
        <TableState loading={data.isLoading || s.sites.isLoading} error={data.error ?? s.sites.error} empty={!!d && !d.rows.length} emptyText={q ? 'No one found.' : 'Nobody worked here in this month.'} />
      </div>
      {rows.length > 0 && <>
        <p className="muted small no-print">{legend && `${legend}. `}A number with + is overtime in hours. Pale marks are drafts. A dot means not marked, a dash not at this site. Press a mark to open that day.</p>
        <PrintOnly><p>{[legend, '+ overtime in hours'].filter(Boolean).join(' · ')}</p></PrintOnly>
      </>}
      {d && d.total > 0 && <Pager total={d.total} one="person" many="people" page={page} pages={all ? 1 : pages} onPage={setPage} />}
    </div>
  );
}

/** One person on one day. The link is left out of the Tab order: 31 stops on each line would lock the keyboard in; the name leads to the same days. */
function Box({ day, date, category, past, site, title }: { day: MonthDay | null; date: string; category: string; past: boolean; site: string; title: string }) {
  if (!day) return <td className="day none" title={`${title}: not at this site`}><span aria-hidden className="no-print">–</span></td>;
  const link = sheetLink({ site: { id: day.siteId }, date, category }), m = day.mark;
  if (!m) return <td className={`day${day.off ? ' off' : ''}`} title={`${title}: ${day.off ?? (past ? 'not marked' : 'to come')}, ${site}`}>{past && !day.off && <Link to={link} tabIndex={-1} className="no-print" aria-label="Not marked">·</Link>}</td>;
  return (
    <td className={`day is-${m.meaning}${m.draft ? ' draft' : ''}`} title={`${title}: ${markWords(m)}${m.draft ? ' (draft)' : ''}, ${site}`}>
      <div><Link to={link} tabIndex={-1}>{m.code}</Link></div>{dayOvertime(day) && <div className="cell-sub">{dayOvertime(day)}</div>}
    </td>
  );
}
