import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { can, monthTotals, type MonthDay, type MonthPerson, type SheetRow } from '@wfp/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExportButtons, PrintHead, PrintOnly } from '@/components/PrintPage';
import { Badge, ListHeader, Pager, Segmented, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { countOf, countWords, dayCode, dayOvertime, DAYS, markName, markWords, MONTH, monthName, say, SHEET_WORDS, sheetLink, weekdayOf, type DaysPage, type MonthPage } from '@/lib/attendance';
import { Speaks, useLanguage, type Language } from '@/lib/language';
import { LIST_WORDS, UI_WORDS, type ListWords } from '@/lib/words';
import { useAuth } from '@/lib/auth';
import { useFormat } from '@/lib/format';
import { useRegisterSites } from '@/lib/register';
import { useWholeList } from '@/lib/wholeList';
import { filterSite, useWorkSite } from '@/lib/workSite';
import { useProjectBox } from '@/components/ProjectBox';
import { MonthPick } from './MonthPick';

/** Attendance & Leave → Attendance History: the sheets of every day, or a month with one column per day. ?view=month keeps the choice. */
export function HistoryPage() {
  const [params, setParams] = useSearchParams();
  const [lang] = useLanguage(), w = LIST_WORDS[lang];
  const view = params.get('view') === 'month' ? 'month' : 'days';
  const pick = <Segmented label={w.show} value={view} onChange={(v) => setParams(v === 'month' ? { view: v } : {}, { replace: true })} options={[{ value: 'days', label: w.days }, { value: 'month', label: w.month }]} />;
  return view === 'month' ? <MonthView pick={pick} lang={lang} w={w} /> : <DaysView pick={pick} lang={lang} w={w} />;
}
type Said = { lang: Language; w: ListWords };

/** The sites to look back at, and the filter that the working site in the top bar may take over. */
function useSites(w: ListWords) {
  const [work] = useWorkSite();
  const sites = useRegisterSites(true), list = sites.data?.sites ?? [];
  const [own, setOwn] = useState('');
  const scoped = filterSite(list, work), siteId = scoped || own;
  const box = !scoped && list.length > 1 && <select aria-label={w.site} value={own} onChange={(e) => setOwn(e.target.value)}><option value="">{w.allSites}</option>{list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>;
  return { sites, siteId, box, name: list.find((s) => s.id === siteId)?.name, many: list.length > 1 };
}
function useTyped() {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);
  return { typed, setTyped, q };
}
function CategoryBox({ value, onChange, all, w }: { value: string; onChange: (v: string) => void; all?: boolean; w: ListWords }) {
  return <select aria-label={w.laborOrStaff} value={value} onChange={(e) => onChange(e.target.value)}>{all && <option value="">{w.both}</option>}<option value="labor">{w.labor}</option><option value="staff">{w.staff}</option></select>;
}

// ---- Days ----

type State = keyof ListWords['states'];
const STATE_KEYS: State[] = ['all', 'frozen', 'submitted', 'draft', 'late', 'waiting'];

function DaysView({ pick, lang, w }: { pick: ReactNode } & Said) {
  const fmt = useFormat();
  const ui = UI_WORDS[lang];
  const s = useSites(w), { typed, setTyped, q } = useTyped();
  const [state, setState] = useState<State>('all');
  const [category, setCategory] = useState('');
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const project = useProjectBox(!!s.siteId, w);
  const key = new URLSearchParams({ state, q, siteId: s.siteId, projectId: project.projectId, category, from, to }).toString();
  useEffect(() => setPage(1), [key]);
  const load = (p: number, size = '') => get<DaysPage>(`${DAYS}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['attendance', 'days', key, page], queryFn: () => load(page), enabled: !!s.sites.data, placeholderData: keepPreviousData });
  const { all, rows, pages, loadAll } = useWholeList<SheetRow>(key, data, load);
  const d = data.data;
  const dates = [from && w.fromDate(fmt.date(from)), to && w.toDate(fmt.date(to))].filter(Boolean).join(' ');
  const excel = () => [
    ['Date', 'Day', 'Site', 'Labor or staff', 'State', 'Late', 'People', 'Present', 'Half day', 'Absent', 'On leave', 'Holiday', 'Overtime hours', 'Overtime not decided', 'Corrections', 'Submitted by', 'Submitted at'],
    ...rows.map((r) => [fmt.date(r.date), weekdayOf(r.date), r.site.name, r.category === 'labor' ? 'Labor' : 'Staff', SHEET_WORDS[r.state].text, r.late ? 'Yes' : '', r.people, countOf(r.counts, 'present'), countOf(r.counts, 'half'), countOf(r.counts, 'absent'),
      countOf(r.counts, 'paid_leave', 'unpaid_leave', 'medical'), countOf(r.counts, 'holiday'), r.overtime, r.overtimeWaiting, r.corrected, r.submittedBy ?? '', r.submittedAt ? fmt.dateTime(r.submittedAt) : '']),
  ];
  return (
    <Speaks lang={lang} className="report-page">
      <ListHeader title={w.history} subtitle={w.historySub} search={typed} onSearch={setTyped} tools={<ExportButtons disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<>{pick}
          <select aria-label={w.state} value={state} onChange={(e) => setState(e.target.value as State)}>{STATE_KEYS.map((x) => <option key={x} value={x}>{w.states[x]}</option>)}</select>
          {project.box}{s.box}
          <CategoryBox value={category} onChange={setCategory} all w={w} />
          <label className="from-to">{w.from}<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="from-to">{w.to}<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        </>} />
      <PrintHead title={w.sheetsTitle} details={[w.states[state], project.name, s.name, category && (category === 'labor' ? w.labor : w.staff), dates, q && ui.filtered(q), !all && pages > 1 && ui.pageOf(page, pages)]} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list">
          <thead><tr><th>{w.date}</th>{s.many && <th>{w.site}</th>}<th>{w.who}</th><th>{w.marks}</th><th className="num">{w.overtime}</th><th>{w.submittedBy}</th><th>{w.state}</th></tr></thead>
          <tbody>{rows.map((r) => {
            const st = SHEET_WORDS[r.state];
            return (
              <tr key={r.id}>
                <td className="card-title nowrap"><div className="cell-main"><Link to={sheetLink(r)}>{fmt.date(r.date)}</Link></div><div className="cell-sub">{weekdayOf(r.date, lang)}</div></td>
                {s.many && <td data-label={w.site}>{r.site.name}</td>}
                <td data-label={w.who}>{r.category === 'labor' ? w.labor : w.staff}</td>
                <td data-label={w.marks}><div>{countWords(r.counts, lang)}</div>{r.corrected > 0 && <div className="cell-sub">{w.corrected(r.corrected)}</div>}</td>
                <td data-label={w.overtime} className="num"><div>{r.overtime ? w.hours(r.overtime) : ''}</div>{r.overtimeWaiting > 0 && <div className="cell-sub nowrap">{w.otWaits(r.overtimeWaiting)}</div>}</td>
                <td data-label={w.submittedBy}><div>{r.submittedBy}</div>{r.submittedAt && <div className="cell-sub">{fmt.dateTime(r.submittedAt)}</div>}</td>
                <td data-label={w.state}><span><Badge tone={st.tone}>{say(st, lang)}</Badge>{r.late && <> <Badge tone="warn">{w.late}</Badge></>}{r.approval === 'waiting' && <> <Badge tone="warn">{w.waitsApproval}</Badge></>}</span></td>
              </tr>
            );
          })}</tbody>
        </table>
        <TableState loading={data.isLoading || s.sites.isLoading} error={data.error ?? s.sites.error} empty={!!d && !d.rows.length} emptyText={state === 'all' && !q && !s.siteId && !category && !dates ? w.noneYet : w.noSheets} />
      </div>
      {d && d.total > 0 && <Pager total={d.total} one={w.sheet} many={w.sheets} page={page} pages={all ? 1 : pages} onPage={setPage} />}
    </Speaks>
  );
}

// ---- Month ----

function MonthView({ pick, lang, w }: { pick: ReactNode } & Said) {
  const fmt = useFormat();
  const ui = UI_WORDS[lang];
  const { me } = useAuth();
  const s = useSites(w), { typed, setTyped, q } = useTyped();
  const thisMonth = fmt.today().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [category, setCategory] = useState('labor');
  const [page, setPage] = useState(1);
  const project = useProjectBox(!!s.siteId, w);
  const key = new URLSearchParams({ month, category, q, siteId: s.siteId, projectId: project.projectId }).toString();
  useEffect(() => setPage(1), [key]);
  const load = (p: number, size = '') => get<MonthPage>(`${MONTH}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['attendance', 'month', key, page], queryFn: () => load(page), enabled: !!s.sites.data, placeholderData: keepPreviousData });
  const { all, rows, pages, loadAll } = useWholeList<MonthPerson>(key, data, load);
  const d = data.data, shownMonth = d?.month ?? month;
  const dates = (rows[0]?.days ?? []).map((_, i) => `${shownMonth}-${String(i + 1).padStart(2, '0')}`);
  const siteOf = (id: string) => d?.sites.find((x) => x.id === id)?.name ?? '';
  const codes = new Map(rows.flatMap((p) => p.days.flatMap((x) => (x?.mark ? [[x.mark.code, markName(x.mark, lang)] as const] : []))));
  const legend = [...codes].map(([code, name]) => `${code} ${name}`).join(' · ');
  const people = !!me && can(me, 'employees');
  const excel = () => [
    ['Number', 'Name', 'Work', ...dates.map((x) => Number(x.slice(8))), 'Present', 'Half day', 'Absent', 'On leave', 'Holiday', 'Hours', 'Overtime approved', 'Overtime not decided'],
    ...rows.map((p) => { const t = monthTotals(p.days); return [p.number, p.name, p.designation, ...p.days.map((x) => [dayCode(x), dayOvertime(x)].filter(Boolean).join(' ')), t.present, t.half, t.absent, t.leave, t.holiday, t.hours, t.overtime, t.overtimeWaiting]; }),
  ];
  return (
    <Speaks lang={lang} className="report-page wide-paper">
      <ListHeader title={w.history} subtitle={w.historySub} search={typed} onSearch={setTyped} tools={<ExportButtons disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<>{pick}<MonthPick month={month} last={thisMonth} onChange={setMonth} lang={lang} /><CategoryBox value={category} onChange={setCategory} w={w} />{project.box}{s.box}</>} />
      <PrintHead title={w.monthTitle((category === 'labor' ? w.labor : w.staff).toLowerCase(), monthName(shownMonth, lang))} details={[project.name, s.name, q && ui.filtered(q), !all && pages > 1 && ui.pageOf(page, pages)]} />
      <div className="table-wrap table-scroll">
        {rows.length > 0 && <table className="grid month-grid">
          <thead><tr><th>{w.name}</th>{dates.map((x) => <th key={x} className={x === d?.today ? 'today' : undefined} title={weekdayOf(x, lang)}><div>{Number(x.slice(8))}</div><div className="cell-sub">{lang === 'ur' ? weekdayOf(x, lang) : weekdayOf(x).slice(0, 2)}</div></th>)}
            <th className="num">{w.present}</th><th className="num">{w.half}</th><th className="num">{w.absent}</th><th className="num">{w.leave}</th><th className="num">{w.holiday}</th><th className="num">{w.overtime}</th></tr></thead>
          <tbody>{rows.map((p) => {
            const t = monthTotals(p.days);
            return (
              <tr key={p.id}>
                <td className="month-who"><div className="cell-main">{people ? <Link to={`/employees/person/${p.id}?tab=attendance`}>{p.name}</Link> : p.name}</div><div className="cell-sub">{p.number}</div></td>
                {p.days.map((x, i) => <Box key={i} day={x} date={dates[i]!} category={p.category} past={dates[i]! <= (d?.today ?? '')} site={x ? siteOf(x.siteId) : ''} title={`${fmt.date(dates[i]!)}, ${weekdayOf(dates[i]!, lang)}`} lang={lang} w={w} />)}
                <td className="num">{t.present || ''}</td><td className="num">{t.half || ''}</td><td className="num">{t.absent || ''}</td><td className="num">{t.leave || ''}</td><td className="num">{t.holiday || ''}</td>
                <td className="num"><div>{t.overtime || ''}</div>{t.overtimeWaiting > 0 && <div className="cell-sub nowrap">{w.otWaitsPlus(t.overtimeWaiting)}</div>}</td>
              </tr>
            );
          })}</tbody>
        </table>}
        <TableState loading={data.isLoading || s.sites.isLoading} error={data.error ?? s.sites.error} empty={!!d && !d.rows.length} emptyText={q ? w.noOne : w.nobodyWorked} />
      </div>
      {rows.length > 0 && <>
        <p className="muted small no-print">{legend && `${legend}${lang === 'ur' ? '۔' : '.'} `}{w.legendHelp}</p>
        <PrintOnly><p>{[legend, w.otPlus].filter(Boolean).join(' · ')}</p></PrintOnly>
      </>}
      {d && d.total > 0 && <Pager total={d.total} one={w.person} many={w.people} page={page} pages={all ? 1 : pages} onPage={setPage} />}
    </Speaks>
  );
}

/** One person on one day. The link is left out of the Tab order: 31 stops on each line would lock the keyboard in; the name leads to the same days. */
function Box({ day, date, category, past, site, title, lang, w }: { day: MonthDay | null; date: string; category: string; past: boolean; site: string; title: string } & Said) {
  if (!day) return <td className="day none" title={`${title}: ${w.notHere}`}><span aria-hidden className="no-print">–</span></td>;
  const link = sheetLink({ site: { id: day.siteId }, date, category }), m = day.mark;
  if (!m) return <td className={`day${day.off ? ' off' : ''}`} title={`${title}: ${day.off ?? (past ? w.notMarked : w.toCome)}, ${site}`}>{past && !day.off && <Link to={link} tabIndex={-1} className="no-print" aria-label={w.notMarked}>·</Link>}</td>;
  return (
    <td className={`day is-${m.meaning}${m.draft ? ' draft' : ''}`} title={`${title}: ${markWords(m, lang)}${m.draft ? ` ${w.draftMark}` : ''}, ${site}`}>
      <div><Link to={link} tabIndex={-1}>{m.code}</Link></div>{dayOvertime(day) && <div className="cell-sub">{dayOvertime(day)}</div>}
    </td>
  );
}
