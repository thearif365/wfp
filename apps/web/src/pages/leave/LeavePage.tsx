import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { can, LEAVE_STATUSES, type LeavePage as Page, type LeaveRow, type LeaveStatus } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, Field, FormDialog, ListHeader, Pager, Segmented, TableState } from '@/components/ui';
import { get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { askConfirm } from '@/lib/confirm';
import { useFormat } from '@/lib/format';
import { days, LEAVE, LEAVE_WORDS } from '@/lib/leave';
import { toast } from '@/lib/toast';
import { useWholeList } from '@/lib/wholeList';
import { filterSite, useWorkSite } from '@/lib/workSite';
import { BalancesTab } from './BalancesTab';
import { LeaveForm } from './LeaveForm';
import { LeaveRegisterTab } from './LeaveRegisterTab';

type Status = LeaveStatus | 'all';
const SHOW: Record<Status, string> = { all: 'All leave', pending: 'Waiting for approval', approved: 'Approved', refused: 'Refused', cancelled: 'Cancelled' };
type Tab = 'requests' | 'balances' | 'register';
type Note = { kind: 'refuse' | 'cancel'; row: LeaveRow; note: string };

/** Attendance & Leave → Leave: paid and unpaid leave, asked for by HR. Approved leave is written on the register. */
export function LeavePage() {
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab'), tab: Tab = asked === 'balances' || asked === 'register' ? asked : 'requests';
  const [work] = useWorkSite();
  const sites = me!.sites.filter((s) => can(me!, 'leave', 'view', s.id));
  const scoped = filterSite(sites, work);
  const tabs = <Segmented label="Show" value={tab} onChange={(t) => setParams(t === 'requests' ? {} : { tab: t })} options={[{ value: 'requests', label: 'Requests' }, { value: 'balances', label: 'Balances' }, { value: 'register', label: 'Register' }]} />;
  return (
    <div className="report-page">
      {tab === 'balances' ? <BalancesTab tabs={tabs} sites={sites} scoped={scoped} /> : tab === 'register' ? <LeaveRegisterTab tabs={tabs} sites={sites} scoped={scoped} /> : <Requests tabs={tabs} sites={sites} scoped={scoped} />}
    </div>
  );
}

function Requests({ tabs, sites, scoped }: { tabs: React.ReactNode; sites: { id: string; name: string }[]; scoped: string }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const { me } = useAuth();
  const [params] = useSearchParams();
  const asked = params.get('status') as Status | null, opened = params.get('open');
  const [status, setStatus] = useState<Status>(asked && asked in SHOW ? asked : 'all');
  const [typed, setTyped] = useState(params.get('q') ?? '');
  const [q, setQ] = useState(typed);
  const [siteId, setSiteId] = useState('');
  const [category, setCategory] = useState('');
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [noting, setNoting] = useState<Note | null>(null);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);
  useEffect(() => setPage(1), [q, scoped, siteId, category, from, to, status]);

  const key = new URLSearchParams({ status, q, siteId: scoped || siteId, category, from, to }).toString();
  const load = (p: number, size = '') => get<Page>(`${LEAVE}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['leave', 'list', key, page], queryFn: () => load(page), placeholderData: keepPreviousData });
  const { all, rows, pages, loadAll } = useWholeList<LeaveRow>(key, data, load);
  const d = data.data;

  const act = useMutation({
    mutationFn: (x: { kind: 'approve' | 'refuse' | 'cancel'; row: LeaveRow; note?: string }) => (x.kind === 'cancel'
      ? post<LeaveRow>(`${LEAVE}/${x.row.id}/cancel`, { reason: x.note }).then((r) => [r])
      : post<LeaveRow[]>(`${LEAVE}/decide`, { ids: [x.row.id], approve: x.kind === 'approve', note: x.note })),
    onSuccess: (r, x) => {
      setNoting(null);
      const replaced = r[0]?.dates.filter((dt) => dt.was).length ?? 0;
      toast({
        approve: `Approved. The leave is on the register.${replaced ? ` ${replaced === 1 ? '1 mark was' : `${replaced} marks were`} replaced; the log keeps the old ${replaced === 1 ? 'one' : 'ones'}.` : ''}`,
        refuse: 'Refused.', cancel: x.row.state === 'approved' ? 'Cancelled. The leave is off the register.' : 'Withdrawn.',
      }[x.kind]);
      void qc.invalidateQueries({ queryKey: ['leave'] }); void qc.invalidateQueries({ queryKey: ['attendance'] });
    },
  });
  const when = (r: LeaveRow) => (r.from === r.to ? fmt.date(r.from) : `${fmt.date(r.from)} to ${fmt.date(r.to)}`);
  const approve = async (r: LeaveRow) => {
    if (await askConfirm({ text: `Approve ${days(r.days)} of ${r.status.name.toLowerCase()} for ${r.employee.name}, ${when(r)}? It is written on the register.`, ok: 'Approve' })) act.mutate({ kind: 'approve', row: r });
  };
  const withdraw = async (r: LeaveRow) => { if (await askConfirm({ text: `Withdraw the leave of ${r.employee.name}, ${when(r)}?`, ok: 'Withdraw' })) act.mutate({ kind: 'cancel', row: r }); };

  const mayAsk = me!.sites.some((s) => can(me!, 'leave', 'edit', s.id));
  const buttons = rows.some((r) => r.mayDecide || r.mayCancel), manySites = sites.length > 1;
  const siteName = sites.find((s) => s.id === (scoped || siteId))?.name;
  const dates = [from && `from ${fmt.date(from)}`, to && `to ${fmt.date(to)}`].filter(Boolean).join(' ');
  const excel = () => [
    ['Number', 'Name', 'Labor or staff', 'Site', 'Kind', 'First day', 'Last day', 'Days', 'Unpaid days', 'Reason', 'Status', 'Asked by', 'Asked on', 'Decided by', 'Decided on', 'Same person', 'Note', 'Marks replaced'],
    ...rows.map((r) => [r.employee.number, r.employee.name, r.category === 'labor' ? 'Labor' : 'Staff', r.site.name, r.status.name, fmt.date(r.from), fmt.date(r.to), r.days, r.unpaidDays, r.reason,
      LEAVE_WORDS[r.state].text, r.requestedBy, fmt.dayOf(r.requestedAt), r.decidedBy ?? '', r.decidedAt ? fmt.dayOf(r.decidedAt) : '', r.own ? 'Yes' : '', r.note ?? '',
      r.dates.filter((x) => x.was).map((x) => `${fmt.date(x.date)}: ${x.was!.code}`).join(', ')]),
  ];

  return (
    <>
      <ListHeader title="Leave" subtitle="Paid and unpaid leave. Approved leave is written on the register for every day that counts." search={typed} onSearch={setTyped}
        onAdd={mayAsk ? () => setAdding(true) : undefined} addLabel="Ask for leave" tools={<ExportButtons name="Leave" disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<>
          {tabs}
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as Status)}>{(['all', ...LEAVE_STATUSES] as const).map((s) => <option key={s} value={s}>{SHOW[s]}</option>)}</select>
          <select aria-label="Labor or staff" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Labor and staff</option><option value="staff">Staff</option><option value="labor">Labor</option></select>
          {!scoped && manySites && <select aria-label="Site" value={siteId} onChange={(e) => setSiteId(e.target.value)}><option value="">All sites</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
          <label className="from-to">From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="from-to">To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        </>} />
      <PrintHead title="Leave" details={[SHOW[status], category === 'labor' ? 'Labor' : category === 'staff' ? 'Staff' : '', siteName, dates, q && `Filter: ${q}`, !all && pages > 1 && `page ${page} of ${pages}`]} />
      {!noting && <ErrorText error={act.error} />}

      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list transfers">
          <thead><tr><th>Name</th><th>Kind</th><th>Days</th>{manySites && <th>Site</th>}<th>Reason</th><th>Asked by</th><th>Status</th>{buttons && <th className="no-print" aria-label="Buttons" />}</tr></thead>
          <tbody>{rows.map((r) => {
            const s = LEAVE_WORDS[r.state], replaced = r.dates.filter((x) => x.was);
            return (
              <tr key={r.id} className={r.id === opened ? 'row-opened' : undefined}>
                <td className="card-title"><span className="cell-main">{r.employee.name}</span><div className="cell-sub"><span className="code">{r.employee.number}</span></div></td>
                <td data-label="Kind"><span className={`mark-chip ${r.status.paid ? 'paid_leave' : 'unpaid_leave'}`}>{r.status.code}</span> {r.status.name}</td>
                <td data-label="Days"><span className="nowrap">{when(r)}</span><div className="cell-sub">{days(r.days)}{r.unpaidDays > 0 && `, ${r.unpaidDays} unpaid`}</div></td>
                {manySites && <td data-label="Site">{r.site.name}</td>}
                <td data-label="Reason" dir="auto">{r.reason}</td>
                <td data-label="Asked by">{r.requestedBy}<div className="cell-sub">{fmt.dayOf(r.requestedAt)}</div></td>
                <td data-label="Status">
                  <Badge tone={s.tone}>{s.text}</Badge>{r.decidedBy && <div className="cell-sub">{r.own ? 'by whoever asked' : `by ${r.decidedBy}`}</div>}
                  {r.note && <div className="cell-sub" dir="auto">{r.note}</div>}{r.needsOther && <div className="cell-sub">Someone else must approve it</div>}
                  {replaced.length > 0 && r.state === 'approved' && <div className="cell-sub" title={replaced.map((x) => `${fmt.date(x.date)}: ${x.was!.code}`).join(', ')}>Replaced {replaced.length === 1 ? '1 mark' : `${replaced.length} marks`}</div>}
                </td>
                {buttons && <td className="no-print"><div className="row-buttons">
                  {r.mayDecide && !r.needsOther && <button type="button" className="btn small primary" disabled={act.isPending} onClick={() => void approve(r)}>Approve</button>}
                  {r.mayDecide && !r.needsOther && <button type="button" className="btn small" disabled={act.isPending} onClick={() => { act.reset(); setNoting({ kind: 'refuse', row: r, note: '' }); }}>Refuse</button>}
                  {r.mayCancel && r.state === 'pending' && (!r.mayDecide || r.needsOther) && <button type="button" className="btn small" disabled={act.isPending} onClick={() => void withdraw(r)}>Withdraw</button>}
                  {r.mayCancel && r.state === 'approved' && <button type="button" className="btn small" disabled={act.isPending} onClick={() => { act.reset(); setNoting({ kind: 'cancel', row: r, note: '' }); }}>Cancel leave</button>}
                </div></td>}
              </tr>
            );
          })}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!d && !d.rows.length} emptyText={q || siteId || scoped || category || dates || status !== 'all' ? 'No leave matches.' : 'No leave yet. Press Ask for leave to add some.'} />
      </div>
      {d && d.total > 0 && <Pager total={d.total} one="leave" many="leaves" page={page} pages={all ? 1 : pages} onPage={setPage} />}

      {adding && <LeaveForm onClose={() => setAdding(false)} />}
      <FormDialog open={!!noting} onClose={() => { setNoting(null); act.reset(); }} title={noting?.kind === 'cancel' ? 'Cancel approved leave' : 'Refuse the leave'}
        subtitle={noting && `${noting.row.employee.name}, ${when(noting.row)}`} submitLabel={noting?.kind === 'cancel' ? 'Cancel leave' : 'Refuse'} cancelLabel="Back" busy={act.isPending} error={act.error}
        onSubmit={() => noting && act.mutate({ kind: noting.kind, row: noting.row, note: noting.note })}>
        {noting && <>
          {noting.kind === 'cancel' && <p>Its marks come off the register. Where a mark was replaced, the old one comes back.</p>}
          <Field label={noting.kind === 'cancel' ? 'Reason' : 'Note'} hint={noting.kind === 'refuse' ? 'Why? Whoever asked sees it in this list.' : undefined} span="full">
            <input dir="auto" value={noting.note} maxLength={250} onChange={(e) => setNoting({ ...noting, note: e.target.value })} /></Field>
        </>}
      </FormDialog>
    </>
  );
}
