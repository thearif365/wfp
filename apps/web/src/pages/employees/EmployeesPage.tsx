import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { formatCnic, PAY_LABELS, type EmployeeCategory } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ListHeader, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { EMPLOYEES, STATUS_WORDS, useEmployeeSites, type EmployeePage, type EmployeeRow } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { useList } from '@/lib/lists';
import { filterSite, useWorkSite } from '@/lib/workSite';
import { EmployeeForm } from './EmployeeForm';

type Status = 'working' | 'left' | 'all';
const WORDS: Record<EmployeeCategory, { title: string; subtitle: string; add: string; empty: string }> = {
  labor: { title: 'Labor', subtitle: 'Workers on a daily wage, at the sites you work with.', add: 'Add worker', empty: 'No workers yet. Add the first one.' },
  staff: { title: 'Staff', subtitle: 'People on a monthly salary, at the sites you work with.', add: 'Add staff member', empty: 'No staff yet. Add the first person.' },
};

/** Workforce → Labor and Workforce → Staff. The server searches, filters and sends 50 at a time; print and files take all. */
export function EmployeesPage({ category }: { category: EmployeeCategory }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const fmt = useFormat();
  const words = WORDS[category];
  const [work] = useWorkSite();
  const sites = useEmployeeSites();
  const designations = useList('designation');
  const departments = useList('department');

  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [f, setF] = useState({ status: 'working' as Status, projectId: '', siteId: '', designationId: '', departmentId: '' });
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  useEffect(() => { const t = setTimeout(() => { setQ(typed.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [typed]);
  const set = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setPage(1); };

  // The working site from the top bar wins over the page's own site and project boxes, which then hide.
  const scoped = filterSite(sites.data ?? [], work);
  useEffect(() => setPage(1), [scoped]);
  const query = new URLSearchParams({ category, q, ...f, ...(scoped ? { siteId: scoped, projectId: '' } : {}) });
  const key = query.toString();
  const load = (p: number, size = '') => get<EmployeePage>(`${EMPLOYEES}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['employees', 'list', key, page], queryFn: () => load(page), enabled: !!sites.data, placeholderData: keepPreviousData });

  // Print and files: every page of this filter, kept on the screen until the filter or the data changes.
  const [whole, setWhole] = useState<{ key: string; at: number; rows: EmployeeRow[] } | null>(null);
  const all = whole && whole.key === key && whole.at === data.dataUpdatedAt ? whole.rows : null;
  const d = data.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  const rows = all ?? d?.rows ?? [];
  const loadAll = async () => {
    if (!d || d.total <= d.pageSize || all) return;
    const found = new Map<string, EmployeeRow>();
    for (let p = 1; p <= Math.ceil(d.total / 500); p++) for (const r of (await load(p, '500')).rows) found.set(r.id, r);
    flushSync(() => setWhole({ key, at: data.dataUpdatedAt, rows: [...found.values()] }));
  };

  // Links from the search box and other pages: ?open=<id> goes to the person's own page.
  const open = params.get('open');
  if (open) return <Navigate to={`/employees/person/${open}`} replace />;

  const mayAdd = !!sites.data?.some((s) => s.mayAdd);
  const payShown = !!sites.data?.some((s) => s.seesPay && (!scoped || s.id === scoped));
  const projects = [...new Map((sites.data ?? []).flatMap((s) => (s.project ? [[s.project.id, s.project] as const] : []))).values()];
  const sitesShown = (sites.data ?? []).filter((s) => !f.projectId || s.project?.id === f.projectId);
  const nameOf = (list: { id: string; name: string }[] | undefined, id: string) => list?.find((x) => x.id === id)?.name;
  const fits = (l: { isActive: boolean; extra: Record<string, unknown> }) => l.isActive && (!l.extra.category || l.extra.category === 'both' || l.extra.category === category);
  const filtered = !!(q || f.projectId || f.siteId || f.designationId || f.departmentId || f.status !== 'working' || scoped);
  const pay = (e: EmployeeRow) => (!e.seesPay ? '' : e.pay ? fmt.money(e.pay.amount) : 'Not set');

  const excel = () => [
    ['Number', 'Name', "Father's name", 'CNIC', 'Mobile', 'Address', 'Designation', 'Department', 'Site', 'Joined', 'Last day', 'Status',
      ...(payShown ? [PAY_LABELS[category], 'From', 'Paid by', 'Bank or wallet', 'Account title', 'Account number'] : [])],
    ...rows.map((e) => [e.number, e.name, e.fatherName, formatCnic(e.cnic), e.phone, e.address, e.designation.name, e.department?.name, e.site.name, fmt.date(e.joiningDate), fmt.date(e.leavingDate), STATUS_WORDS[e.status].text,
      ...(payShown ? [e.pay ? { money: e.pay.amount } : '', fmt.date(e.pay?.fromDate), e.paymentMethod?.name, e.bankName, e.accountTitle, e.accountNumber] : [])].map((v) => v ?? '')),
  ];

  return (
    <div className="report-page">
      <ListHeader title={words.title} subtitle={words.subtitle} search={typed} onSearch={setTyped} onAdd={mayAdd ? () => setAdding(true) : undefined} addLabel={words.add}
        tools={<ExportButtons disabled={!rows.length} rows={excel} prepare={loadAll} />} />
      <PrintHead title={words.title} details={[
        f.status === 'left' ? 'People who left' : f.status === 'all' ? 'Working and left' : false, scoped ? nameOf(sites.data, scoped) : nameOf(sites.data, f.siteId) ?? nameOf(projects, f.projectId),
        nameOf(designations.data, f.designationId), nameOf(departments.data, f.departmentId), q && `Filter: ${q}`, !all && pages > 1 && `page ${page} of ${pages}`]} />
      <div className="filters no-print">
        <select aria-label="Status" value={f.status} onChange={(e) => set({ status: e.target.value as Status })}>
          <option value="working">Working now</option><option value="left">Left</option><option value="all">Working and left</option>
        </select>
        {!scoped && projects.length > 1 && (
          <select aria-label="Project" value={f.projectId} onChange={(e) => set({ projectId: e.target.value, siteId: '' })}>
            <option value="">All projects</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        {!scoped && (sites.data?.length ?? 0) > 1 && (
          <select aria-label="Site" value={f.siteId} onChange={(e) => set({ siteId: e.target.value })}>
            <option value="">All sites</option>{sitesShown.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <select aria-label="Designation" value={f.designationId} onChange={(e) => set({ designationId: e.target.value })}>
          <option value="">All designations</option>{designations.data?.filter(fits).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <select aria-label="Department" value={f.departmentId} onChange={(e) => set({ departmentId: e.target.value })}>
          <option value="">All departments</option>{departments.data?.filter((l) => l.isActive).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </div>

      <div className="table-wrap table-scroll people">
        <table className="grid phone-cards phone-list">
          <thead><tr><th>Name</th><th>Designation</th><th>CNIC</th><th>Mobile</th><th>Site</th><th>Joined</th>{payShown && <th className="num">{PAY_LABELS[category]}</th>}<th>Status</th></tr></thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className="clickable" tabIndex={0} onClick={() => navigate(`/employees/person/${e.id}`)} onKeyDown={(k) => k.key === 'Enter' && navigate(`/employees/person/${e.id}`)}>
                <td className="card-title"><div className="cell-main">{e.name}</div><div className="cell-sub"><span className="code">{e.number}</span>{e.fatherName && ` · ${e.fatherName}`}</div></td>
                <td data-label="Designation">{e.designation.name}{e.department && <div className="cell-sub">{e.department.name}</div>}</td>
                <td data-label="CNIC" className="nowrap">{formatCnic(e.cnic) || <span className="muted">-</span>}</td>
                <td data-label="Mobile" className="nowrap">{e.phone ?? <span className="muted">-</span>}</td>
                <td data-label="Site">{e.site.name}</td>
                <td data-label="Joined" className="nowrap">{fmt.date(e.joiningDate)}</td>
                {payShown && <td data-label={PAY_LABELS[category]} className="num">{e.seesPay && !e.pay ? <Badge tone="warn">Not set</Badge> : pay(e)}</td>}
                <td data-label="Status"><Badge tone={STATUS_WORDS[e.status].tone}>{STATUS_WORDS[e.status].text}</Badge>{e.leavingDate && <div className="cell-sub">Last day {fmt.date(e.leavingDate)}</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <TableState loading={data.isLoading || sites.isLoading} error={data.error ?? sites.error} empty={!!d && !d.rows.length}
          emptyText={filtered ? 'Nobody matches.' : mayAdd ? words.empty : 'Nobody here yet.'} emptyAdd={!filtered && mayAdd ? words.add : undefined} />
      </div>
      {d && d.total > 0 && (
        <p className="table-note no-print">
          {d.total.toLocaleString('en')} {d.total === 1 ? 'person' : 'people'}{!all && pages > 1 && ` · page ${page} of ${pages} `}
          {!all && page > 1 && <button type="button" className="link" onClick={() => setPage(page - 1)}>Previous</button>}{' '}
          {!all && page < pages && <button type="button" className="link" onClick={() => setPage(page + 1)}>Next</button>}
        </p>
      )}
      <EmployeeForm open={adding} category={category} onClose={() => setAdding(false)} />
    </div>
  );
}
