import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { can, RUN_WORDS, type EmployeeCategory, type PayrollRunPage, type PayrollRunRow, type PayrollSiteSum, type PayrollSummary } from '@wfp/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ListHeader, Pager, Segmented, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormat } from '@/lib/format';
import { PAYROLL_RUNS, PAYROLL_SUMMARY } from '@/lib/payroll';
import { useWholeList } from '@/lib/wholeList';
import { filterSite, useWorkSite } from '@/lib/workSite';
import { placeOf } from './PayrollListPage';
import { PAY, runPath } from '@/lib/payroll-words';

type Tab = 'runs' | 'sites';
/** The first day of the month two months back: three months of payroll to start with. */
const threeMonths = (today: string) => { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 2); return d.toISOString().slice(0, 10); };

/** Payroll → Payroll History: finalized, paid and reversed payrolls, and what they cost per site and project. */
export function PayrollHistoryPage() {
  const fmt = useFormat();
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'sites' ? 'sites' : 'runs';
  const category: EmployeeCategory = params.get('category') === 'staff' ? 'staff' : 'labor';
  const go = (t: Tab, c: EmployeeCategory) => setParams({ ...(t === 'runs' ? {} : { tab: t }), ...(c === 'labor' ? {} : { category: c }) });
  const [work] = useWorkSite();
  const sites = me!.sites.filter((s) => can(me!, 'payroll', 'view', s.id));
  const scoped = filterSite(sites, work);
  const [siteId, setSiteId] = useState('');
  const [from, setFrom] = useState(() => threeMonths(fmt.today())), [to, setTo] = useState(() => fmt.today());
  const site = scoped || siteId;
  const siteName = sites.find((s) => s.id === site)?.name;
  const dates = from && to ? `${fmt.date(from)} to ${fmt.date(to)}` : '';
  const tabs = <>
    <Segmented<EmployeeCategory> label="Payroll" value={category} onChange={(c) => go(tab, c)} options={[{ value: 'labor', label: 'Labor' }, { value: 'staff', label: 'Staff' }]} />
    <Segmented<Tab> label="Show" value={tab} onChange={(t) => go(t, category)} options={[{ value: 'runs', label: 'Payrolls' }, { value: 'sites', label: 'By site' }]} />
  </>;
  const filters = <>
    {tabs}
    {!scoped && sites.length > 1 && <select aria-label="Site" value={siteId} onChange={(e) => setSiteId(e.target.value)}><option value="">All sites</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
    <label className="from-to">From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
    <label className="from-to">To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
  </>;
  return (
    <div className="report-page">
      {tab === 'sites' ? <BySite key={category} category={category} filters={filters} from={from} to={to} site={site} details={[PAY[category].title, siteName, dates]} /> : <Runs key={category} category={category} filters={filters} from={from} to={to} site={site} details={[PAY[category].title, siteName, dates]} />}
    </div>
  );
}

interface TabProps { category: EmployeeCategory; filters: ReactNode; from: string; to: string; site: string; details: (string | undefined)[] }

function Runs({ category, filters, from, to, site, details }: TabProps) {
  const fmt = useFormat();
  const [typed, setTyped] = useState(''), [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);
  useEffect(() => setPage(1), [q, from, to, site]);
  const key = new URLSearchParams({ category, status: 'done', ...(from ? { from } : {}), ...(to ? { to } : {}), ...(site ? { siteId: site } : {}), ...(q ? { q } : {}) }).toString();
  const load = (p: number, size = '') => get<PayrollRunPage>(`${PAYROLL_RUNS}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['payroll', 'runs', key, page], queryFn: () => load(page), placeholderData: keepPreviousData });
  const { all, rows, pages, loadAll } = useWholeList<PayrollRunRow>(key, data, load);
  const d = data.data;
  const excel = () => [
    ['Number', 'From', 'To', 'For', 'People', 'Gross', 'Deductions', 'Advances', 'Net', 'Status'],
    ...rows.map((r) => [r.number, fmt.date(r.from), fmt.date(r.to), placeOf(r), r.people, r.gross, r.deductions, r.advances, r.net, RUN_WORDS[r.status].text]),
  ];
  const counted = rows.filter((r) => r.status !== 'reversed');
  return <>
    <ListHeader title="Payroll History" subtitle="Payrolls that were finalized, paid or reversed. Open one for its registers and slips." search={typed} onSearch={setTyped}
      tools={<ExportButtons name="Payroll history" disabled={!rows.length} rows={excel} prepare={loadAll} />} filters={filters} />
    <PrintHead title="Payroll history" details={[...details, q && `Filter: ${q}`, !all && pages > 1 && `page ${page} of ${pages}`]} />
    <div className="table-wrap table-scroll">
      <table className="grid phone-cards phone-list">
        <thead><tr><th>Payroll</th><th>Period</th><th>For</th><th className="num">People</th><th className="num">Gross</th><th className="num">Net</th><th>Status</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} className={r.status === 'reversed' ? 'muted' : undefined}>
            <td className="card-title"><Link to={runPath(category, r.id)} className="cell-main"><span className="code">{r.number}</span></Link></td>
            <td data-label="Period" className="nowrap">{fmt.date(r.from)} – {fmt.date(r.to)}</td>
            <td data-label="For">{placeOf(r)}</td>
            <td data-label="People" className="num">{r.people}</td>
            <td data-label="Gross" className="num nowrap">{fmt.money(r.gross)}</td>
            <td data-label="Net" className="num nowrap"><strong>{fmt.money(r.net)}</strong></td>
            <td data-label="Status"><Badge tone={RUN_WORDS[r.status].tone}>{RUN_WORDS[r.status].text}</Badge></td>
          </tr>
        ))}</tbody>
        {all && counted.length > 0 && <tfoot><tr><th colSpan={3}>Total, not counting reversed payrolls</th><td className="num">{counted.reduce((s, r) => s + r.people, 0)}</td>
          <td className="num nowrap">{fmt.money(counted.reduce((s, r) => s + r.gross, 0))}</td><td className="num nowrap"><strong>{fmt.money(counted.reduce((s, r) => s + r.net, 0))}</strong></td><td /></tr></tfoot>}
      </table>
      <TableState loading={data.isLoading} error={data.error} empty={!!d && !d.rows.length} emptyText={q ? 'No payroll matches.' : 'No payroll was finalized in these dates.'} />
    </div>
    {d && d.total > 0 && <Pager total={d.total} one="payroll" many="payrolls" page={page} pages={all ? 1 : pages} onPage={setPage} />}
  </>;
}

const SUMS = ['basic', 'overtime', 'allowances', 'gross', 'deductions', 'advances', 'net'] as const;
type Totals = Pick<PayrollSiteSum, 'people' | 'days' | 'overtimeHours' | (typeof SUMS)[number]>;
const add = (rows: PayrollSiteSum[]): Totals => {
  const t: Totals = { people: 0, days: 0, overtimeHours: 0, basic: 0, overtime: 0, allowances: 0, gross: 0, deductions: 0, advances: 0, net: 0 };
  for (const r of rows) for (const k of Object.keys(t) as (keyof Totals)[]) t[k] += r[k];
  for (const k of Object.keys(t) as (keyof Totals)[]) t[k] = Math.round(t[k] * 100) / 100;
  return t;
};

function BySite({ category, filters, from, to, site, details }: TabProps) {
  const fmt = useFormat();
  const ready = !!from && !!to && from <= to;
  const data = useQuery({ queryKey: ['payroll', 'summary', category, from, to], queryFn: () => get<PayrollSummary>(`${PAYROLL_SUMMARY}?category=${category}&from=${from}&to=${to}`), enabled: ready, placeholderData: keepPreviousData });
  const [typed, setTyped] = useState('');
  const words = typed.trim().toLowerCase();
  const rows = (data.data?.rows ?? []).filter((r) => (!site || r.site.id === site) && (!words || [r.site.name, r.site.code, r.project?.name ?? '', r.project?.code ?? ''].some((t) => t.toLowerCase().includes(words))));
  const projects = [...new Map(rows.map((r) => [r.project?.id ?? '', r.project])).entries()];
  const total = add(rows);
  const num = (n: number) => String(Math.round(n * 100) / 100);
  const cells = (t: Totals) => <>
    <td data-label="People" className="num">{t.people}</td><td data-label="Days" className="num">{num(t.days)}</td><td data-label="OT hours" className="num">{num(t.overtimeHours)}</td>
    {SUMS.map((k) => <td key={k} data-label={k[0]!.toUpperCase() + k.slice(1)} className="num nowrap">{k === 'net' ? <strong>{fmt.money(t[k])}</strong> : fmt.money(t[k])}</td>)}
  </>;
  const excel = () => [
    ['Project code', 'Project', 'Site code', 'Site', 'People', 'Days', 'Overtime hours', 'Basic', 'Overtime', 'Allowances', 'Gross', 'Deductions', 'Advances', 'Net'],
    ...rows.map((r) => [r.project?.code ?? '', r.project?.name ?? '', r.site.code, r.site.name, r.people, r.days, r.overtimeHours, ...SUMS.map((k) => r[k])]),
    ['', 'Total', '', '', total.people, total.days, total.overtimeHours, ...SUMS.map((k) => total[k])],
  ];
  return <>
    <ListHeader title="Payroll History" subtitle="What finalized payroll cost per site and project. Days count at the site worked; allowances, deductions and advances at the site that paid the person."
      search={typed} onSearch={setTyped}
      tools={<ExportButtons name="Payroll by site" disabled={!rows.length} rows={excel} />} filters={filters} />
    <PrintHead title="Payroll by site" details={[...details, words && `Filter: ${typed.trim()}`, data.data && `${data.data.runs} payrolls`]} />
    {!ready && <div className="alert warn" role="status">Pick the first and the last day.</div>}
    <div className="table-wrap table-scroll">
      <table className="grid phone-cards phone-list">
        <thead><tr><th>Site</th><th className="num">People</th><th className="num">Days</th><th className="num">OT hours</th><th className="num">Basic</th><th className="num">Overtime</th><th className="num">Allowances</th>
          <th className="num">Gross</th><th className="num">Deductions</th><th className="num">Advances</th><th className="num">Net</th></tr></thead>
        {projects.map(([key, project]) => {
          const mine = rows.filter((r) => (r.project?.id ?? '') === key);
          return <tbody key={key}>
            {mine.map((r) => <tr key={r.site.id}><td className="card-title"><span className="cell-main">{r.site.name}</span><div className="cell-sub"><span className="code">{r.site.code}</span>{project && <> · {project.name}</>}</div></td>{cells(r)}</tr>)}
            {projects.length > 1 && <tr className="subtotal"><th scope="row">{project ? project.name : 'No project'}</th>{cells(add(mine))}</tr>}
          </tbody>;
        })}
        {rows.length > 0 && <tfoot><tr><th scope="row">Total</th>{cells(total)}</tr></tfoot>}
      </table>
      <TableState loading={data.isLoading} error={data.error} empty={ready && !!data.data && !rows.length} emptyText="No payroll was finalized for a period ending in these dates." />
    </div>
    {data.data && rows.length > 0 && <p className="muted">From {data.data.runs === 1 ? '1 finalized payroll' : `${data.data.runs} finalized payrolls`} whose period ends in these dates. Reversed payrolls are not counted.</p>}
  </>;
}
