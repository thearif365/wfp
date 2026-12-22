import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { can, RUN_STATUSES, RUN_WORDS, type PayrollRunDetail, type PayrollRunPage, type PayrollRunRow, type RunScope, type RunStatus } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Box } from '@/components/PersonPicker';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, Field, FormDialog, ListHeader, Pager, Segmented, TableState } from '@/components/ui';
import { get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormat } from '@/lib/format';
import { PAYROLL_PERIOD, PAYROLL_RUNS, type PayPeriodInfo } from '@/lib/payroll';
import { useWholeList } from '@/lib/wholeList';

type Show = RunStatus | 'open' | 'all';
const SHOW: Record<Show, string> = { all: 'All payrolls', open: 'Not approved yet', ...Object.fromEntries(RUN_STATUSES.map((s) => [s, RUN_WORDS[s].text])) as Record<RunStatus, string> };
const SCOPES: Record<RunScope, string> = { site: 'One site', project: 'A project', company: 'Whole company' };

export const placeOf = (r: Pick<PayrollRunRow, 'scope' | 'place'>) => (r.scope === 'company' ? 'Whole company' : r.place?.name ?? '');

/** Payroll → Labor Payroll: the payrolls made for a pay period, and making a new one. */
export function LaborPayrollPage() {
  const fmt = useFormat();
  const { me } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [show, setShow] = useState<Show>(() => (['all', 'open', ...RUN_STATUSES] as string[]).includes(params.get('status') ?? '') ? params.get('status') as Show : 'all');
  const [typed, setTyped] = useState(params.get('q') ?? ''), [q, setQ] = useState(typed);
  const [page, setPage] = useState(1);
  const [making, setMaking] = useState(false);
  const [form, setForm] = useState(0);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);
  useEffect(() => setPage(1), [q, show]);
  // ?open=<id> from search or a notification: the run's own page
  const open = params.get('open');
  useEffect(() => { if (open) navigate(`/payroll/labor/${open}`, { replace: true }); }, [open, navigate]);

  const key = new URLSearchParams({ category: 'labor', status: show, ...(q ? { q } : {}) }).toString();
  const load = (p: number, size = '') => get<PayrollRunPage>(`${PAYROLL_RUNS}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['payroll', 'runs', key, page], queryFn: () => load(page), placeholderData: keepPreviousData });
  const { all, rows, pages, loadAll } = useWholeList<PayrollRunRow>(key, data, load);
  const d = data.data;
  const mayMake = me!.sites.some((s) => can(me!, 'payroll', 'edit', s.id));
  const period = (r: PayrollRunRow) => `${fmt.date(r.from)} – ${fmt.date(r.to)}`;
  const excel = () => [
    ['Number', 'From', 'To', 'For', 'People', 'Gross', 'Deductions', 'Advances', 'Net', 'Status', 'Problems that hold it up', 'Calculated by', 'Calculated on'],
    ...rows.map((r) => [r.number, fmt.date(r.from), fmt.date(r.to), placeOf(r), r.people, r.gross, r.deductions, r.advances, r.net, RUN_WORDS[r.status].text, r.blocking, r.calculatedBy, fmt.dayOf(r.calculatedAt)]),
  ];

  return (
    <div className="report-page">
      <ListHeader title="Labor Payroll" subtitle="Wages for a pay period, worked out from the attendance, the wages and the payroll rules of each day." search={typed} onSearch={setTyped}
        onAdd={mayMake ? () => { setForm((n) => n + 1); setMaking(true); } : undefined} addLabel="New payroll"
        tools={<ExportButtons name="Labor payrolls" disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<select aria-label="Status" value={show} onChange={(e) => setShow(e.target.value as Show)}>{(['all', 'open', ...RUN_STATUSES] as const).map((s) => <option key={s} value={s}>{SHOW[s]}</option>)}</select>} />
      <PrintHead title="Labor payrolls" details={[SHOW[show], q && `Filter: ${q}`, !all && pages > 1 && `page ${page} of ${pages}`]} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list">
          <thead><tr><th>Payroll</th><th>Period</th><th>For</th><th className="num">People</th><th className="num">Gross</th><th className="num">Net</th><th>Status</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td className="card-title"><Link to={`/payroll/labor/${r.id}`} className="cell-main"><span className="code">{r.number}</span></Link><div className="cell-sub">{r.calculatedBy}, {fmt.dayOf(r.calculatedAt)}</div></td>
              <td data-label="Period" className="nowrap">{period(r)}</td>
              <td data-label="For">{placeOf(r)}<div className="cell-sub">{SCOPES[r.scope]}</div></td>
              <td data-label="People" className="num">{r.people}</td>
              <td data-label="Gross" className="num nowrap">{fmt.money(r.gross)}</td>
              <td data-label="Net" className="num nowrap"><strong>{fmt.money(r.net)}</strong></td>
              <td data-label="Status"><Badge tone={RUN_WORDS[r.status].tone}>{RUN_WORDS[r.status].text}</Badge>
                {r.blocking > 0 && <div className="cell-sub text-danger">{r.blocking === 1 ? '1 problem holds it up' : `${r.blocking} problems hold it up`}</div>}</td>
            </tr>
          ))}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!d && !d.rows.length} emptyText={q || show !== 'all' ? 'No payroll matches.' : mayMake ? 'No payroll yet. Press New payroll to make the first one.' : 'No payroll yet.'} />
      </div>
      {d && d.total > 0 && <Pager total={d.total} one="payroll" many="payrolls" page={page} pages={all ? 1 : pages} onPage={setPage} />}
      <NewRunForm key={form} open={making} onClose={() => setMaking(false)} />
    </div>
  );
}

interface ProjectPick { id: string; code: string; name: string }

/** A new labor payroll: a day in the period, and for which sites. */
function NewRunForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const navigate = useNavigate();
  const { me } = useAuth();
  const sites = me!.sites.filter((s) => can(me!, 'payroll', 'edit', s.id));
  const everySite = me!.sites.length > 0 && sites.length === me!.sites.length;
  const [date, setDate] = useState('');
  const [scope, setScope] = useState<RunScope>('site');
  const [siteId, setSiteId] = useState(sites[0]?.id ?? '');
  const [projectId, setProjectId] = useState('');
  const [wrong, setWrong] = useState('');
  const now = useQuery({ queryKey: ['payroll', 'period', 'today'], queryFn: () => get<PayPeriodInfo>(`${PAYROLL_PERIOD}?category=labor&date=${fmt.today()}`), enabled: open });
  // Start at the last period that has ended: that is the one usually paid.
  useEffect(() => { if (now.data && !date) setDate(now.data.previous.from); }, [now.data, date]);
  const period = useQuery({ queryKey: ['payroll', 'period', date], queryFn: () => get<PayPeriodInfo>(`${PAYROLL_PERIOD}?category=labor&date=${date}`), enabled: open && !!date });
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<ProjectPick[]>('/api/v1/projects'), enabled: open && scope === 'project' && can(me!, 'projects') });
  useEffect(() => { if (!projectId && projects.data?.length) setProjectId(projects.data[0].id); }, [projects.data, projectId]);

  const make = useMutation({
    mutationFn: () => post<PayrollRunDetail>(PAYROLL_RUNS, { category: 'labor', date, scope, siteId: scope === 'site' ? siteId : null, projectId: scope === 'project' ? projectId : null }),
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ['payroll'] }); onClose(); navigate(`/payroll/labor/${r.id}`); },
  });
  const submit = () => {
    const bad = !date ? 'Pick a day of the pay period.' : scope === 'site' && !siteId ? 'Pick the site.' : scope === 'project' && !projectId ? 'Pick the project.' : '';
    setWrong(bad);
    if (!bad) make.mutate();
  };
  const p = period.data;
  const scopes = (['site', 'project', 'company'] as RunScope[]).filter((s) => s === 'site' || everySite || s === 'project');
  return (
    <FormDialog open={open} onClose={onClose} title="New labor payroll" submitLabel="Calculate" doneText="Calculated." busy={make.isPending} error={wrong ? new Error(wrong) : make.error} onSubmit={submit}>
      <Field label="A day in the pay period" needed hint={p ? `Pay period: ${fmt.date(p.from)} to ${fmt.date(p.to)}.` : undefined}>
        <input type="date" value={date} max={now.data?.today} onChange={(e) => { setWrong(''); setDate(e.target.value); }} />
      </Field>
      <Box label="For" full><Segmented label="For" value={scope} onChange={(s) => { setWrong(''); setScope(s); }} options={scopes.map((s) => ({ value: s, label: SCOPES[s] }))} /></Box>
      {scope === 'site' && <Field label="Site" needed><select value={siteId} onChange={(e) => setSiteId(e.target.value)}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
      {scope === 'project' && <Field label="Project" needed><select value={projectId} onChange={(e) => setProjectId(e.target.value)}>{(projects.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
      <p className="muted" style={{ gridColumn: '1 / -1' }}>
        Each worker is paid in the payroll of the site they are at on their last day of the period; each day still counts for the site worked.
        A day with no attendance holds the payroll up until it is entered.
      </p>
    </FormDialog>
  );
}
