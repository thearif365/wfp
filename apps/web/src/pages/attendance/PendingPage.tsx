import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { addDays, PENDING_DUE, type PendingRow } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ListHeader, Pager, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { PENDING, pendingWords, sheetLink, weekdayOf, type PendingPage as Page } from '@/lib/attendance';
import { useFormat } from '@/lib/format';
import { Speaks, useLanguage } from '@/lib/language';
import { LIST_WORDS, UI_WORDS } from '@/lib/words';
import { useRegisterSites } from '@/lib/register';
import { useWholeList } from '@/lib/wholeList';
import { filterSite, useWorkSite } from '@/lib/workSite';

/** English words for the Excel file; the screen uses the words of its language. */
const DUE = { overdue: { text: 'Overdue', tone: 'danger' }, open: { text: 'Still in time', tone: 'neutral' }, hr: { text: 'Waits for approval', tone: 'warn' } } as const;
type Due = PendingRow['due'] | 'all';

/** Attendance & Leave → Pending Submissions: the days a site has not finished, and whom to call. */
export function PendingPage() {
  const fmt = useFormat();
  const [lang] = useLanguage(), w = LIST_WORDS[lang], ui = UI_WORDS[lang];
  const [params] = useSearchParams();
  const [work] = useWorkSite();
  const sites = useRegisterSites(), list = sites.data?.sites ?? [];
  const asked = params.get('due') as Due | null;
  const [due, setDue] = useState<Due>(asked && asked in DUE ? asked : 'all');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [own, setOwn] = useState(params.get('site') ?? '');
  const today = fmt.today();
  const [from, setFrom] = useState(() => addDays(today, -30)), [to, setTo] = useState(today);
  const [page, setPage] = useState(1);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);
  const scoped = filterSite(list, work), siteId = scoped || (list.some((s) => s.id === own) ? own : ''), many = list.length > 1;

  const key = new URLSearchParams({ due, q, siteId, from, to }).toString();
  useEffect(() => setPage(1), [key]);
  const load = (p: number, size = '') => get<Page>(`${PENDING}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['attendance', 'pending', key, page], queryFn: () => load(page), enabled: !!sites.data, placeholderData: keepPreviousData });
  const { all, rows, pages, loadAll } = useWholeList<PendingRow>(key, data, load);
  const d = data.data;
  const moment = (local: string) => `${fmt.date(local.slice(0, 10))} ${local.slice(11)}`;
  const label = (x: PendingRow['due']) => `${w.due[x]}${d ? ` (${d.counts[x]})` : ''}`;
  const excel = () => [
    ['Date', 'Day', 'Site', 'Project', 'Labor or staff', 'State', 'What is missing', 'People', 'Marked', 'Submit by', 'Timekeeper', 'Phone'],
    ...rows.map((r) => [fmt.date(r.date), weekdayOf(r.date), r.site.name, r.site.project ?? '', r.category === 'labor' ? 'Labor' : 'Staff', DUE[r.due].text, pendingWords(r), r.people, r.marked, moment(r.deadline), r.timekeepers.map((t) => t.name).join(', '), r.timekeepers.map((t) => t.phone).filter(Boolean).join(', ')]),
  ];
  return (
    <Speaks lang={lang} className="report-page">
      <ListHeader title={w.pending} subtitle={w.pendingSub} search={typed} onSearch={setTyped} tools={<ExportButtons disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<>
          <select aria-label={w.state} value={due} onChange={(e) => setDue(e.target.value as Due)}><option value="all">{w.everything}</option>{PENDING_DUE.map((x) => <option key={x} value={x}>{label(x)}</option>)}</select>
          {!scoped && many && <select aria-label={w.site} value={siteId} onChange={(e) => setOwn(e.target.value)}><option value="">{w.allSites}</option>{list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
          <label className="from-to">{w.from}<input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label className="from-to">{w.to}<input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        </>} />
      <PrintHead title={w.pendingTitle} details={[due === 'all' ? w.everything : w.due[due], list.find((s) => s.id === siteId)?.name, `${w.fromDate(fmt.date(from))} ${w.toDate(fmt.date(to))}`, q && ui.filtered(q), !all && pages > 1 && ui.pageOf(page, pages)]} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list">
          <thead><tr><th>{w.date}</th>{many && <th>{w.site}</th>}<th>{w.who}</th><th>{w.missing}</th><th>{w.submitBy}</th><th>{w.timekeeper}</th><th>{w.state}</th><th className="no-print" aria-label={w.open} /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td className="card-title nowrap"><div className="cell-main">{fmt.date(r.date)}</div><div className="cell-sub">{r.date === today ? w.today : weekdayOf(r.date, lang)}</div></td>
              {many && <td data-label={w.site}><div>{r.site.name}</div>{r.site.project && <div className="cell-sub">{r.site.project}</div>}</td>}
              <td data-label={w.who}><div>{r.category === 'labor' ? w.labor : w.staff}</div><div className="cell-sub nowrap">{w.peopleCount(r.people)}</div></td>
              <td data-label={w.missing}>{pendingWords(r, lang)}</td>
              <td data-label={w.submitBy}><span dir="ltr">{moment(r.deadline)}</span></td>
              <td data-label={w.timekeeper}>{r.timekeepers.length ? r.timekeepers.map((t, i) => <div key={i}>{t.name}{t.phone && <> <a className="cell-sub nowrap" dir="ltr" href={`tel:${t.phone.replace(/[^\d+]/g, '')}`}>{t.phone}</a></>}</div>) : <span className="muted">{w.nobodyNamed}</span>}</td>
              <td data-label={w.state}><span><Badge tone={DUE[r.due].tone}>{w.due[r.due]}</Badge></span></td>
              <td className="no-print"><Link className="btn small" to={sheetLink({ site: r.site, date: r.date, category: r.category })} aria-label={w.openDay(r.site.name, fmt.date(r.date), r.category === 'labor' ? w.labor : w.staff)}>{w.open}</Link></td>
            </tr>
          ))}</tbody>
        </table>
        <TableState loading={data.isLoading || sites.isLoading} error={data.error ?? sites.error} empty={!!d && !d.rows.length} emptyText={due === 'all' && !q && !siteId ? w.allIn : w.nothingMatches} />
      </div>
      {d && d.total > 0 && <Pager total={d.total} one={w.sheet} many={w.sheets} page={page} pages={all ? 1 : pages} onPage={setPage} />}
    </Speaks>
  );
}
