import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CORRECTION_STATUSES, type CorrectionRow, type CorrectionStatus } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, Field, FormDialog, ListHeader, Pager, TableState } from '@/components/ui';
import { get, post } from '@/lib/api';
import { CORRECTION_WORDS, CORRECTIONS, markWords, sheetLink, type CorrectionPage } from '@/lib/attendance';
import { askConfirm } from '@/lib/confirm';
import { useFormat } from '@/lib/format';
import { useRegisterSites } from '@/lib/register';
import { toast } from '@/lib/toast';
import { useWholeList } from '@/lib/wholeList';
import { filterSite, useWorkSite } from '@/lib/workSite';

type Status = CorrectionStatus | 'all';
const SHOW: Record<Status, string> = { all: 'All corrections', pending: 'Waiting for approval', approved: 'Corrected', refused: 'Refused', cancelled: 'Withdrawn' };
type Deed = { kind: 'approve' | 'refuse'; ids: string[]; note?: string } | { kind: 'withdraw'; id: string };

/** Attendance & Leave → Corrections: changes asked for on locked sheets. They are asked for on the register itself. */
export function CorrectionsPage() {
  const qc = useQueryClient();
  const fmt = useFormat();
  const [params] = useSearchParams();
  const [work] = useWorkSite();
  const sites = useRegisterSites(), list = sites.data?.sites ?? [];
  const asked = params.get('status') as Status | null;
  const [status, setStatus] = useState<Status>(asked && asked in SHOW ? asked : 'all');
  const [typed, setTyped] = useState(params.get('q') ?? '');
  const [q, setQ] = useState(typed);
  const [siteId, setSiteId] = useState('');
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [refusing, setRefusing] = useState<{ row: CorrectionRow; note: string } | null>(null);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);
  const scoped = filterSite(list, work);
  useEffect(() => setPage(1), [q, scoped]);

  const key = new URLSearchParams({ status, q, siteId: scoped || siteId }).toString();
  const load = (p: number, size = '') => get<CorrectionPage>(`${CORRECTIONS}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['attendance', 'corrections', key, page], queryFn: () => load(page), enabled: !!sites.data, placeholderData: keepPreviousData });
  useEffect(() => setPicked([]), [key, page, data.dataUpdatedAt]);
  const { all, rows, pages, loadAll } = useWholeList<CorrectionRow>(key, data, load);
  const d = data.data;

  const act = useMutation({
    mutationFn: (x: Deed) => (x.kind === 'withdraw' ? post(`${CORRECTIONS}/${x.id}/cancel`, {}) : post(`${CORRECTIONS}/decide`, { ids: x.ids, approve: x.kind === 'approve', note: x.note })),
    onSuccess: (_r, x) => {
      setRefusing(null);
      toast({ approve: 'Approved. The register is corrected.', refuse: 'Refused. The register stays as it was.', withdraw: 'Withdrawn.' }[x.kind]);
      void qc.invalidateQueries({ queryKey: ['attendance'] });
    },
  });
  const approve = async (x: CorrectionRow[]) => {
    const one = x[0]!, overtime = x.some((r) => r.wanted.overtime && r.wanted.overtime !== r.old?.overtime);
    const text = <>{x.length === 1 ? `Change ${one.employee.name} on ${fmt.date(one.date)} to "${markWords(one.wanted)}"?` : `Approve ${x.length} corrections?`}{overtime && <><br />The new overtime counts as approved too.</>}</>;
    if (await askConfirm({ text, ok: 'Approve' })) act.mutate({ kind: 'approve', ids: x.map((r) => r.id) });
  };
  const withdraw = async (r: CorrectionRow) => { if (await askConfirm({ text: `Withdraw the request for ${r.employee.name} on ${fmt.date(r.date)}?`, ok: 'Withdraw' })) act.mutate({ kind: 'withdraw', id: r.id }); };

  const ready = rows.filter((r) => r.mayDecide && !r.needsOther), chosen = ready.filter((r) => picked.includes(r.id));
  const buttons = rows.some((r) => r.mayDecide || r.mayCancel), manySites = list.length > 1;
  const siteName = list.find((s) => s.id === (scoped || siteId))?.name;
  const excel = () => [
    ['Date', 'Labor or staff', 'Number', 'Name', 'Site', 'Was', 'Was hours', 'Was overtime', 'Was note', 'New', 'New hours', 'New overtime', 'New note', 'Reason', 'Status', 'Asked by', 'Asked on', 'Decided by', 'Decided on', 'Same person', 'Note'],
    ...rows.map((r) => [fmt.date(r.date), r.category === 'labor' ? 'Labor' : 'Staff', r.employee.number, r.employee.name, r.site.name, r.old?.name ?? 'Not marked', r.old?.hours ?? '', r.old?.overtime ?? '', r.old?.remarks ?? '',
      r.wanted.name, r.wanted.hours, r.wanted.overtime, r.wanted.remarks ?? '', r.reason, CORRECTION_WORDS[r.status].text, r.requestedBy, fmt.dayOf(r.requestedAt), r.decidedBy ?? '', r.decidedAt ? fmt.dayOf(r.decidedAt) : '', r.own ? 'Yes' : '', r.note ?? '']),
  ];

  return (
    <div className="report-page">
      <ListHeader title="Corrections" subtitle={<>Changes to days that are already locked, and marks from a phone without internet that met another change. To ask for one, open the day in <Link to="/attendance/daily">Daily Attendance</Link> and press Correct.</>} search={typed} onSearch={setTyped}
        tools={<ExportButtons disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<>
          <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value as Status); setPage(1); }}>{(['all', ...CORRECTION_STATUSES] as const).map((s) => <option key={s} value={s}>{SHOW[s]}</option>)}</select>
          {!scoped && manySites && <select aria-label="Site" value={siteId} onChange={(e) => { setSiteId(e.target.value); setPage(1); }}><option value="">All sites</option>{list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
          {ready.length > 1 && <button type="button" className="btn" onClick={() => setPicked(chosen.length === ready.length ? [] : ready.map((r) => r.id))}>{chosen.length === ready.length ? 'Pick none' : 'Pick all waiting'}</button>}
          {chosen.length > 0 && <button type="button" className="btn primary" disabled={act.isPending} onClick={() => void approve(chosen)}>Approve {chosen.length} picked</button>}
        </>} />
      <PrintHead title="Attendance corrections" details={[SHOW[status], siteName, q && `Filter: ${q}`, !all && pages > 1 && `page ${page} of ${pages}`]} />
      {!refusing && <ErrorText error={act.error} />}

      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list transfers">
          <thead><tr>{ready.length > 1 && <th className="no-print" aria-label="Pick" />}<th>Name</th><th>Date</th>{manySites && <th>Site</th>}<th>Was</th><th>Should be</th><th>Reason</th><th>Asked by</th><th>Status</th>{buttons && <th className="no-print" aria-label="Buttons" />}</tr></thead>
          <tbody>{rows.map((r) => {
            const s = CORRECTION_WORDS[r.status];
            return (
              <tr key={r.id}>
                {ready.length > 1 && <td className="no-print pick">{ready.includes(r) && <input type="checkbox" aria-label={`Pick ${r.employee.name}, ${fmt.date(r.date)}`} checked={picked.includes(r.id)} onChange={() => setPicked((x) => (x.includes(r.id) ? x.filter((i) => i !== r.id) : [...x, r.id]))} />}</td>}
                <td className="card-title"><span className="cell-main">{r.employee.name}</span><div className="cell-sub"><span className="code">{r.employee.number}</span></div></td>
                <td data-label="Date" className="nowrap"><Link to={sheetLink(r)}>{fmt.date(r.date)}</Link></td>
                {manySites && <td data-label="Site">{r.site.name}</td>}
                <td data-label="Was">{markWords(r.old)}</td>
                <td data-label="Should be"><strong>{markWords(r.wanted)}</strong></td>
                <td data-label="Reason">{r.reason}</td>
                <td data-label="Asked by">{r.requestedBy}<div className="cell-sub">{fmt.dayOf(r.requestedAt)}{r.fromPhone && <>, from a phone without internet</>}</div></td>
                <td data-label="Status">
                  <Badge tone={s.tone}>{s.text}</Badge>{r.decidedBy && <div className="cell-sub">{r.own ? 'asked and approved by the same person' : `by ${r.decidedBy}`}</div>}
                  {r.note && <div className="cell-sub">{r.note}</div>}{r.needsOther && <div className="cell-sub">Someone else must approve it</div>}
                </td>
                {buttons && <td className="no-print"><div className="row-buttons">
                  {r.mayDecide && !r.needsOther && <button type="button" className="btn small primary" disabled={act.isPending} onClick={() => void approve([r])}>Approve</button>}
                  {r.mayDecide && !r.needsOther && <button type="button" className="btn small" disabled={act.isPending} onClick={() => { act.reset(); setRefusing({ row: r, note: '' }); }}>Refuse</button>}
                  {r.mayCancel && (!r.mayDecide || r.needsOther) && <button type="button" className="btn small" disabled={act.isPending} onClick={() => void withdraw(r)}>Withdraw</button>}
                </div></td>}
              </tr>
            );
          })}</tbody>
        </table>
        <TableState loading={data.isLoading || sites.isLoading} error={data.error ?? sites.error} empty={!!d && !d.rows.length} emptyText={q || siteId || scoped || status !== 'all' ? 'No corrections match.' : 'No corrections yet.'} />
      </div>
      {d && d.total > 0 && <Pager total={d.total} one="correction" many="corrections" page={page} pages={all ? 1 : pages} onPage={setPage} />}

      <FormDialog open={!!refusing} onClose={() => { setRefusing(null); act.reset(); }} title="Refuse the correction" subtitle={refusing && `${refusing.row.employee.name}, ${fmt.date(refusing.row.date)}: ${markWords(refusing.row.wanted)}`}
        submitLabel="Refuse" busy={act.isPending} error={act.error} onSubmit={() => refusing && act.mutate({ kind: 'refuse', ids: [refusing.row.id], note: refusing.note })}>
        {refusing && <Field label="Note" hint="Why? The timekeeper sees it in this list."><input value={refusing.note} maxLength={250} onChange={(e) => setRefusing({ ...refusing, note: e.target.value })} /></Field>}
      </FormDialog>
    </div>
  );
}
