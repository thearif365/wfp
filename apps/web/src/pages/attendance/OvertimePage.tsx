import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { hasRight, type OvertimeRow } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, Field, FormDialog, ListHeader, Pager, TableState } from '@/components/ui';
import { get, post } from '@/lib/api';
import { OVERTIME, OVERTIME_WORDS, sheetLink, type OvertimeList } from '@/lib/attendance';
import { useAuth } from '@/lib/auth';
import { askConfirm } from '@/lib/confirm';
import { useFormat } from '@/lib/format';
import { useRegisterSites } from '@/lib/register';
import { toast } from '@/lib/toast';
import { useWholeList } from '@/lib/wholeList';
import { filterSite, useWorkSite } from '@/lib/workSite';

const SHOW = { pending: 'Waiting for approval', approved: 'Approved', refused: 'Refused', all: 'All overtime' } as const;
type Status = keyof typeof SHOW;
const sumOf = (rows: OvertimeRow[]) => rows.reduce((n, r) => n + Math.round(r.mark.overtime * 100), 0) / 100;

/** Attendance & Leave → Overtime Approval: the overtime on submitted sheets. Only approved hours will be paid. */
export function OvertimePage() {
  const qc = useQueryClient();
  const fmt = useFormat();
  const { me } = useAuth();
  const [params] = useSearchParams();
  const [work] = useWorkSite();
  const sites = useRegisterSites(), list = (sites.data?.sites ?? []).filter((s) => hasRight(me!, 'attendance.approve', s.id));
  const asked = params.get('status') as Status | null;
  const [status, setStatus] = useState<Status>(asked && asked in SHOW ? asked : 'pending');
  const [typed, setTyped] = useState(params.get('q') ?? '');
  const [q, setQ] = useState(typed);
  const [siteId, setSiteId] = useState('');
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [refusing, setRefusing] = useState<{ rows: OvertimeRow[]; note: string } | null>(null);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);
  const scoped = filterSite(list, work);
  useEffect(() => setPage(1), [q, scoped, siteId, from, to, status]);

  const key = new URLSearchParams({ status, q, siteId: scoped || siteId, from, to }).toString();
  const load = (p: number, size = '') => get<OvertimeList>(`${OVERTIME}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['attendance', 'overtime', key, page], queryFn: () => load(page), enabled: !!sites.data, placeholderData: keepPreviousData });
  useEffect(() => setPicked([]), [key, page, data.dataUpdatedAt]);
  const { all, rows, pages, loadAll } = useWholeList<OvertimeRow>(key, data, load);
  const d = data.data;

  const act = useMutation({
    mutationFn: (x: { rows: OvertimeRow[]; approve: boolean; note?: string }) => post(`${OVERTIME}/decide`, { items: x.rows.map((r) => ({ id: r.id, overtime: r.mark.overtime })), approve: x.approve, note: x.note }),
    onSuccess: (_r, x) => { setRefusing(null); toast(x.approve ? 'Approved.' : 'Refused.'); void qc.invalidateQueries({ queryKey: ['attendance'] }); },
  });
  const what = (x: OvertimeRow[]) => (x.length === 1 ? `${x[0]!.employee.name}, ${fmt.date(x[0]!.date)}: ${x[0]!.mark.overtime} h` : `${x.length} entries, ${sumOf(x)} h together`);
  const approve = async (x: OvertimeRow[]) => { if (await askConfirm({ text: `Approve this overtime? ${what(x)}.`, ok: 'Approve' })) act.mutate({ rows: x, approve: true }); };
  const refuse = (x: OvertimeRow[]) => { act.reset(); setRefusing({ rows: x, note: '' }); };

  const ready = rows.filter((r) => r.status === 'pending' && !r.needsOther), chosen = ready.filter((r) => picked.includes(r.id));
  const siteName = list.find((s) => s.id === (scoped || siteId))?.name, manySites = list.length > 1;
  const dates = [from && `from ${fmt.date(from)}`, to && `to ${fmt.date(to)}`].filter(Boolean).join(' ');
  const excel = () => [
    ['Date', 'Labor or staff', 'Number', 'Name', 'Site', 'Mark', 'Hours', 'Overtime', 'Note', 'Submitted by', 'Approval', 'Decided by', 'Decided on', 'Decision note'],
    ...rows.map((r) => [fmt.date(r.date), r.category === 'labor' ? 'Labor' : 'Staff', r.employee.number, r.employee.name, r.site.name, r.mark.name, r.mark.hours, r.mark.overtime, r.mark.remarks ?? '', r.enteredBy ?? '',
      OVERTIME_WORDS[r.status].text, r.decidedBy ?? '', r.decidedAt ? fmt.dayOf(r.decidedAt) : '', r.note ?? '']),
  ];

  return (
    <div className="report-page">
      <ListHeader title="Overtime Approval" subtitle="Overtime from submitted sheets. Only approved hours are paid." search={typed} onSearch={setTyped} tools={<ExportButtons disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<>
          <select aria-label="Approval" value={status} onChange={(e) => setStatus(e.target.value as Status)}>{(Object.keys(SHOW) as Status[]).map((s) => <option key={s} value={s}>{SHOW[s]}</option>)}</select>
          {!scoped && manySites && <select aria-label="Site" value={siteId} onChange={(e) => setSiteId(e.target.value)}><option value="">All sites</option>{list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
          <label className="from-to">From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="from-to">To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
          {ready.length > 1 && <button type="button" className="btn" onClick={() => setPicked(chosen.length === ready.length ? [] : ready.map((r) => r.id))}>{chosen.length === ready.length ? 'Pick none' : 'Pick all waiting'}</button>}
          {chosen.length > 0 && <><button type="button" className="btn primary" disabled={act.isPending} onClick={() => void approve(chosen)}>Approve {chosen.length} ({sumOf(chosen)} h)</button>
            <button type="button" className="btn" disabled={act.isPending} onClick={() => refuse(chosen)}>Refuse {chosen.length}</button></>}
        </>} />
      <PrintHead title="Overtime" details={[SHOW[status], siteName, dates, q && `Filter: ${q}`, d && `${d.hours} hours`, !all && pages > 1 && `page ${page} of ${pages}`]} />
      {!refusing && <ErrorText error={act.error} />}

      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list transfers">
          <thead><tr>{ready.length > 1 && <th className="no-print" aria-label="Pick" />}<th>Name</th><th>Date</th>{manySites && <th>Site</th>}<th>Mark</th><th className="num">Overtime</th><th>Submitted by</th><th>Approval</th><th className="no-print" aria-label="Buttons" /></tr></thead>
          <tbody>{rows.map((r) => {
            const s = OVERTIME_WORDS[r.status];
            return (
              <tr key={r.id}>
                {ready.length > 1 && <td className="no-print pick">{ready.includes(r) && <input type="checkbox" aria-label={`Pick ${r.employee.name}, ${fmt.date(r.date)}`} checked={picked.includes(r.id)} onChange={() => setPicked((x) => (x.includes(r.id) ? x.filter((i) => i !== r.id) : [...x, r.id]))} />}</td>}
                <td className="card-title"><span className="cell-main">{r.employee.name}</span><div className="cell-sub"><span className="code">{r.employee.number}</span></div></td>
                <td data-label="Date" className="nowrap"><Link to={sheetLink(r)}>{fmt.date(r.date)}</Link></td>
                {manySites && <td data-label="Site">{r.site.name}</td>}
                <td data-label="Mark">{r.mark.name}, <span className="nowrap">{r.mark.hours} h</span>{r.mark.remarks && <div className="cell-sub">{r.mark.remarks}</div>}</td><td data-label="Overtime" className="num"><strong>{r.mark.overtime}</strong></td>
                <td data-label="Submitted by">{r.enteredBy}</td>
                <td data-label="Approval">
                  <Badge tone={s.tone}>{s.text}</Badge>{r.decidedBy && <div className="cell-sub">by {r.decidedBy}</div>}{r.note && <div className="cell-sub">{r.note}</div>}
                  {r.needsOther && r.status !== 'approved' && <div className="cell-sub">Someone else must approve it</div>}
                </td>
                <td className="no-print"><div className="row-buttons">
                  {r.status !== 'approved' && !r.needsOther && <button type="button" className={`btn small${r.status === 'pending' ? ' primary' : ''}`} disabled={act.isPending} onClick={() => void approve([r])}>Approve</button>}
                  {r.status !== 'refused' && <button type="button" className="btn small" disabled={act.isPending} onClick={() => refuse([r])}>Refuse</button>}
                </div></td>
              </tr>
            );
          })}</tbody>
        </table>
        <TableState loading={data.isLoading || sites.isLoading} error={data.error ?? sites.error} empty={!!d && !d.rows.length} emptyText={status === 'pending' && !q && !siteId && !dates ? 'No overtime waits for approval.' : 'No overtime matches.'} />
      </div>
      {d && d.total > 0 && <><p className="muted no-print">{d.hours} hours of overtime in this list.</p><Pager total={d.total} one="entry" many="entries" page={page} pages={all ? 1 : pages} onPage={setPage} /></>}

      <FormDialog open={!!refusing} onClose={() => { setRefusing(null); act.reset(); }} title="Refuse overtime" subtitle={refusing && what(refusing.rows)} submitLabel="Refuse" busy={act.isPending} error={act.error}
        onSubmit={() => refusing && act.mutate({ rows: refusing.rows, approve: false, note: refusing.note })}>
        {refusing && <Field label="Note" hint="Why? The timekeeper sees it on the register."><input value={refusing.note} maxLength={250} onChange={(e) => setRefusing({ ...refusing, note: e.target.value })} /></Field>}
      </FormDialog>
    </div>
  );
}
