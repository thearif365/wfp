import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TRANSFER_STATUSES, type TransferStatus } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, Field, FormDialog, ListHeader, TableState } from '@/components/ui';
import { get, post } from '@/lib/api';
import { askConfirm } from '@/lib/confirm';
import { transferWords, TRANSFERS, useEmployeeSites, type TransferPage, type TransferRow } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { toast } from '@/lib/toast';
import { filterSite, useWorkSite } from '@/lib/workSite';
import { TransferForm } from './TransferForm';

type Status = TransferStatus | 'all';
const SHOW: Record<Status, string> = { all: 'All transfers', pending: 'Waiting for approval', approved: 'Approved', refused: 'Refused', cancelled: 'Cancelled' };
type Deed = { kind: 'approve' | 'refuse'; ids: string[]; note?: string } | { kind: 'cancel'; id: string; note?: string };

/** Workforce → Site Transfers: who moves where and from when, and the requests that wait for a yes or no. */
export function TransfersPage() {
  const qc = useQueryClient();
  const fmt = useFormat();
  const [params] = useSearchParams();
  const [work] = useWorkSite();
  const sites = useEmployeeSites();
  const asked = params.get('status') as Status | null;
  const [status, setStatus] = useState<Status>(asked && asked in SHOW ? asked : 'all');
  const [typed, setTyped] = useState(params.get('q') ?? '');
  const [q, setQ] = useState(typed);
  const [siteId, setSiteId] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [noteFor, setNoteFor] = useState<{ kind: 'refuse' | 'cancel'; ids: string[]; what: string; note: string } | null>(null);
  useEffect(() => { const t = setTimeout(() => { setQ(typed.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [typed]);

  const scoped = filterSite(sites.data ?? [], work);
  useEffect(() => setPage(1), [scoped]);
  const key = new URLSearchParams({ status, q, siteId: scoped || siteId }).toString();
  const load = (p: number, size = '') => get<TransferPage>(`${TRANSFERS}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['employees', 'transfers', key, page], queryFn: () => load(page), enabled: !!sites.data, placeholderData: keepPreviousData });
  useEffect(() => setPicked([]), [key, page, data.dataUpdatedAt]);

  // Print and files: every page of this filter, as on the people lists.
  const [whole, setWhole] = useState<{ key: string; at: number; rows: TransferRow[] } | null>(null);
  const all = whole && whole.key === key && whole.at === data.dataUpdatedAt ? whole.rows : null;
  const d = data.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  const rows = all ?? d?.rows ?? [];
  const loadAll = async () => {
    if (!d || d.total <= d.pageSize || all) return;
    const found = new Map<string, TransferRow>();
    for (let p = 1; p <= Math.ceil(d.total / 500); p++) for (const r of (await load(p, '500')).rows) found.set(r.id, r);
    flushSync(() => setWhole({ key, at: data.dataUpdatedAt, rows: [...found.values()] }));
  };

  const act = useMutation({
    mutationFn: (x: Deed) => (x.kind === 'cancel' ? post(`${TRANSFERS}/${x.id}/cancel`, { note: x.note }) : post(`${TRANSFERS}/decide`, { ids: x.ids, approve: x.kind === 'approve', note: x.note })),
    onSuccess: (_r, x) => { setNoteFor(null); toast({ approve: 'Approved.', refuse: 'Refused.', cancel: 'Cancelled.' }[x.kind]); void qc.invalidateQueries({ queryKey: ['employees'] }); },
  });
  const approve = async (list: TransferRow[]) => {
    const one = list[0]!;
    const text = list.length === 1 ? `Move ${one.employee.name} from ${one.from} to ${one.to} from ${fmt.date(one.startDate)}?` : `Approve ${list.length} transfers?`;
    if (await askConfirm({ text, ok: 'Approve' })) act.mutate({ kind: 'approve', ids: list.map((t) => t.id) });
  };
  const ask = (kind: 'refuse' | 'cancel', t: TransferRow) => { act.reset(); setNoteFor({ kind, ids: [t.id], what: `${t.employee.name}: ${t.from} to ${t.to} from ${fmt.date(t.startDate)}`, note: '' }); };

  const mayAdd = !!sites.data?.some((s) => s.mayMove) && sites.data.filter((s) => s.mayAdd).length > 0 && sites.data.length > 1;
  const ready = rows.filter((t) => t.mayDecide && !t.needsOther);
  const chosen = ready.filter((t) => picked.includes(t.id));
  const buttons = rows.some((t) => t.mayDecide || t.mayCancel);
  const siteName = sites.data?.find((s) => s.id === (scoped || siteId))?.name;

  const excel = () => [
    ['Number', 'Employee number', 'Name', 'From', 'To', 'First day', 'Reason', 'Status', 'Asked by', 'Asked on', 'Decided by', 'Decided on', 'Same person', 'Note'],
    ...rows.map((t) => [t.number, t.employee.number, t.employee.name, t.from, t.to, fmt.date(t.startDate), t.reason, transferWords(t).text, t.requestedBy, fmt.dayOf(t.requestedAt), t.decidedBy,
      t.decidedAt && fmt.dayOf(t.decidedAt), t.own ? 'Yes' : '', t.note].map((v) => v ?? '')),
  ];

  return (
    <div className="report-page">
      <ListHeader title="Site Transfers" subtitle="People moving from one site to another." search={typed} onSearch={setTyped} onAdd={mayAdd ? () => setAdding(true) : undefined} addLabel="New transfer"
        tools={<ExportButtons disabled={!rows.length} rows={excel} prepare={loadAll} />} />
      <PrintHead title="Site Transfers" details={[SHOW[status], siteName, q && `Filter: ${q}`, !all && pages > 1 && `page ${page} of ${pages}`]} />
      <div className="filters no-print">
        <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value as Status); setPage(1); }}>
          {(['all', ...TRANSFER_STATUSES] as const).map((s) => <option key={s} value={s}>{SHOW[s]}</option>)}
        </select>
        {!scoped && (sites.data?.length ?? 0) > 1 && (
          <select aria-label="Site" value={siteId} onChange={(e) => { setSiteId(e.target.value); setPage(1); }}>
            <option value="">All sites</option>{sites.data!.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        {ready.length > 1 && <button type="button" className="btn" onClick={() => setPicked(chosen.length === ready.length ? [] : ready.map((t) => t.id))}>{chosen.length === ready.length ? 'Pick none' : 'Pick all waiting'}</button>}
        {chosen.length > 0 && <button type="button" className="btn primary" disabled={act.isPending} onClick={() => void approve(chosen)}>Approve {chosen.length} picked</button>}
      </div>
      {!noteFor && <ErrorText error={act.error} />}

      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list transfers">
          <thead><tr>{ready.length > 1 && <th className="no-print" aria-label="Pick" />}<th>Name</th><th>From</th><th>To</th><th>First day</th><th>Reason</th><th>Asked by</th><th>Status</th>{buttons && <th className="no-print" aria-label="Buttons" />}</tr></thead>
          <tbody>
            {rows.map((t) => {
              const w = transferWords(t);
              return (
                <tr key={t.id}>
                  {ready.length > 1 && <td className="no-print pick">{ready.includes(t) && <input type="checkbox" aria-label={`Pick ${t.employee.name}`} checked={picked.includes(t.id)} onChange={() => setPicked((x) => (x.includes(t.id) ? x.filter((i) => i !== t.id) : [...x, t.id]))} />}</td>}
                  <td className="card-title"><Link className="cell-main" to={`/employees/person/${t.employee.id}`}>{t.employee.name}</Link><div className="cell-sub"><span className="code">{t.employee.number}</span>{t.number && ` · ${t.number}`}</div></td>
                  <td data-label="From">{t.from}</td><td data-label="To">{t.to}</td>
                  <td data-label="First day" className="nowrap">{fmt.date(t.startDate)}</td>
                  <td data-label="Reason">{t.reason}</td>
                  <td data-label="Asked by">{t.requestedBy}<div className="cell-sub">{fmt.dayOf(t.requestedAt)}</div></td>
                  <td data-label="Status"><Badge tone={w.tone}>{w.text}</Badge>{t.decidedBy && <div className="cell-sub">{t.own ? 'asked and approved by the same person' : `by ${t.decidedBy}`}</div>}{t.note && <div className="cell-sub">{t.note}</div>}{t.needsOther && t.mayDecide && <div className="cell-sub">Someone else must approve it</div>}</td>
                  {buttons && (
                    <td className="no-print"><div className="row-buttons">
                      {t.mayDecide && !t.needsOther && <button type="button" className="btn small primary" disabled={act.isPending} onClick={() => void approve([t])}>Approve</button>}
                      {t.mayDecide && !t.needsOther && <button type="button" className="btn small" onClick={() => ask('refuse', t)}>Refuse</button>}
                      {t.mayCancel && (!t.mayDecide || t.needsOther) && <button type="button" className="btn small" onClick={() => ask('cancel', t)}>Cancel</button>}
                    </div></td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        <TableState loading={data.isLoading || sites.isLoading} error={data.error ?? sites.error} empty={!!d && !d.rows.length}
          emptyText={q || siteId || scoped || status !== 'all' ? 'No transfers match.' : 'No transfers yet.'} emptyAdd={!q && !siteId && status === 'all' && mayAdd ? 'New transfer' : undefined} />
      </div>
      {d && d.total > 0 && (
        <p className="table-note no-print">
          {d.total.toLocaleString('en')} {d.total === 1 ? 'transfer' : 'transfers'}{!all && pages > 1 && ` · page ${page} of ${pages} `}
          {!all && page > 1 && <button type="button" className="link" onClick={() => setPage(page - 1)}>Previous</button>}{' '}
          {!all && page < pages && <button type="button" className="link" onClick={() => setPage(page + 1)}>Next</button>}
        </p>
      )}

      <TransferForm open={adding} onClose={() => setAdding(false)} />
      <FormDialog open={!!noteFor} onClose={() => { setNoteFor(null); act.reset(); }} title={noteFor?.kind === 'cancel' ? 'Cancel the transfer' : 'Refuse the transfer'} subtitle={noteFor?.what}
        submitLabel={noteFor?.kind === 'cancel' ? 'Cancel the transfer' : 'Refuse'} busy={act.isPending} error={act.error}
        onSubmit={() => noteFor && act.mutate(noteFor.kind === 'cancel' ? { kind: 'cancel', id: noteFor.ids[0]!, note: noteFor.note } : { kind: 'refuse', ids: noteFor.ids, note: noteFor.note })}>
        {noteFor && <Field label="Note" hint="Why? It shows in the list and in the person's history."><input value={noteFor.note} maxLength={250} onChange={(e) => setNoteFor({ ...noteFor, note: e.target.value })} /></Field>}
      </FormDialog>
    </div>
  );
}
