import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { can, hasRight, MEDICAL_STATUSES, type MedicalPage as Page, type MedicalRow, type MedicalStatus } from '@wfp/shared';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, Field, FormDialog, ListHeader, Pager, Segmented, TableState } from '@/components/ui';
import { get, getBlob, post, uploadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { askConfirm } from '@/lib/confirm';
import { useFormat } from '@/lib/format';
import { days } from '@/lib/leave';
import { MEDICAL, MEDICAL_STATE } from '@/lib/medical';
import { fileSize, openInTab, prepareDocument } from '@/lib/pictures';
import { toast } from '@/lib/toast';
import { useWholeList } from '@/lib/wholeList';
import { filterSite, useWorkSite } from '@/lib/workSite';
import { MedicalForm } from './MedicalForm';
import { MedicalRegisterTab } from './MedicalRegisterTab';
import { PhoneMedical } from './PhoneMedical';

type Status = MedicalStatus | 'all';
const SHOW: Record<Status, string> = { all: 'All medical leave', pending: 'Waiting for a decision', approved: 'Approved', refused: 'Refused', cancelled: 'Cancelled' };
type Note = { kind: 'refuse' | 'cancel' | 'comment'; row: MedicalRow; note: string };

/**
 * Attendance & Leave → Medical Leave. Whoever may approve medical leave somewhere gets HR's list; a timekeeper gets the phone screen
 * to report it, in English or Urdu.
 */
export function MedicalPage() {
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const [work] = useWorkSite();
  const decides = me!.sites.some((s) => can(me!, 'medical', 'view', s.id) && hasRight(me!, 'medical.approve', s.id));
  const reports = me!.sites.some((s) => can(me!, 'medical', 'edit', s.id));
  // A timekeeper reports from the phone; HR, and whoever only looks (management), get the list and the register.
  if (!decides && reports) return <PhoneMedical />;
  const sites = me!.sites.filter((s) => can(me!, 'medical', 'view', s.id));
  const scoped = filterSite(sites, work);
  const tab = params.get('tab') === 'register' ? 'register' : 'list';
  const tabs = <Segmented label="Show" value={tab} onChange={(t) => setParams(t === 'list' ? {} : { tab: t })} options={[{ value: 'list', label: 'Medical leave' }, { value: 'register', label: 'Register' }]} />;
  return (
    <div className="report-page">
      {tab === 'register' ? <MedicalRegisterTab tabs={tabs} sites={sites} scoped={scoped} /> : <OfficeList tabs={tabs} sites={sites} scoped={scoped} />}
    </div>
  );
}

/** Opens the certificate in a new tab. */
export const lookAt = (r: MedicalRow) => openInTab(() => getBlob(`${MEDICAL}/${r.id}/certificate`));
/** Sends a picked file as the certificate: big photos are made smaller first. */
export async function sendCertificate(id: string, file: File) {
  const { blob, name } = await prepareDocument(file);
  return uploadFile<MedicalRow>(`${MEDICAL}/${id}/certificate?${new URLSearchParams({ name })}`, blob, 'PUT');
}

function OfficeList({ tabs, sites, scoped }: { tabs: React.ReactNode; sites: { id: string; name: string }[]; scoped: string }) {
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
  const [attachTo, setAttachTo] = useState<MedicalRow | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);
  useEffect(() => setPage(1), [q, scoped, siteId, category, from, to, status]);

  const key = new URLSearchParams({ status, q, siteId: scoped || siteId, category, from, to }).toString();
  const load = (p: number, size = '') => get<Page>(`${MEDICAL}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['medical', 'list', key, page], queryFn: () => load(page), placeholderData: keepPreviousData });
  const { all, rows, pages, loadAll } = useWholeList<MedicalRow>(key, data, load);
  const d = data.data;
  const done = () => { void qc.invalidateQueries({ queryKey: ['medical'] }); void qc.invalidateQueries({ queryKey: ['attendance'] }); void qc.invalidateQueries({ queryKey: ['leave'] }); };

  const act = useMutation({
    mutationFn: (x: { kind: 'approve' | 'refuse' | 'cancel' | 'comment'; row: MedicalRow; note?: string }) => (x.kind === 'cancel'
      ? post<MedicalRow>(`${MEDICAL}/${x.row.id}/cancel`, { reason: x.note }).then((r) => [r])
      : x.kind === 'comment' ? post<MedicalRow>(`${MEDICAL}/${x.row.id}/comment`, { comment: x.note }).then((r) => [r])
        : post<MedicalRow[]>(`${MEDICAL}/decide`, { ids: [x.row.id], approve: x.kind === 'approve', comment: x.note || null })),
    onSuccess: (r, x) => {
      setNoting(null);
      const replaced = r[0]?.dates.filter((dt) => dt.was).length ?? 0;
      toast({
        approve: `Approved. The medical leave is on the register.${replaced ? ` ${replaced === 1 ? '1 mark was' : `${replaced} marks were`} replaced; the log keeps the old ${replaced === 1 ? 'one' : 'ones'}.` : ''}`,
        refuse: 'Refused. Whoever reported it is told.', comment: 'Comment saved. Whoever reported it is told.',
        cancel: x.row.state === 'approved' ? 'Cancelled. The medical leave is off the register.' : 'Withdrawn.',
      }[x.kind]);
      done();
    },
  });
  const attach = useMutation({
    mutationFn: (x: { row: MedicalRow; file: File }) => sendCertificate(x.row.id, x.file),
    onSuccess: (r) => { toast(r.state === 'approved' && attachTo?.state === 'pending' ? 'Certificate added. The medical leave is approved and on the register.' : 'Certificate added.'); setAttachTo(null); done(); },
  });
  const [lookError, setLookError] = useState<unknown>(null);
  const look = (r: MedicalRow) => { setLookError(null); void lookAt(r).catch(setLookError); };

  const when = (r: MedicalRow) => (r.from === r.to ? fmt.date(r.from) : `${fmt.date(r.from)} to ${fmt.date(r.to)}`);
  const approve = async (r: MedicalRow) => {
    if (await askConfirm({ text: `Approve ${days(r.days)} of medical leave for ${r.employee.name}, ${when(r)}? It is written on the register.`, ok: 'Approve' })) act.mutate({ kind: 'approve', row: r });
  };
  const withdraw = async (r: MedicalRow) => { if (await askConfirm({ text: `Withdraw the medical leave of ${r.employee.name}, ${when(r)}?`, ok: 'Withdraw' })) act.mutate({ kind: 'cancel', row: r }); };
  const open = (kind: Note['kind'], row: MedicalRow) => { act.reset(); setNoting({ kind, row, note: kind === 'comment' ? row.comment ?? '' : '' }); };

  const mayReport = me!.sites.some((s) => can(me!, 'medical', 'edit', s.id));
  const buttons = rows.some((r) => r.mayDecide || r.mayCancel || r.mayComment || r.mayAttach), manySites = sites.length > 1;
  const siteName = sites.find((s) => s.id === (scoped || siteId))?.name;
  const dates = [from && `from ${fmt.date(from)}`, to && `to ${fmt.date(to)}`].filter(Boolean).join(' ');
  const excel = () => [
    ['Number', 'Name', 'Labor or staff', 'Site', 'First day', 'Last day', 'Days', 'Paid days', 'Uses ordinary leave', 'Note', 'Reported by', 'Reported on', 'From the phone', 'Certificate', 'Status', 'Decided by', 'Decided on', 'HR comment', 'Marks replaced'],
    ...rows.map((r) => [r.employee.number, r.employee.name, r.category === 'labor' ? 'Labor' : 'Staff', r.site.name, fmt.date(r.from), fmt.date(r.to), r.days, r.paidDays,
      r.dates.filter((x) => x.usesLeave).length, r.note, r.reportedBy, fmt.dayOf(r.reportedAt), r.fromPhone ? 'Yes' : '', r.certificate ? 'Added' : r.certificateNeeded ? 'Needed' : '',
      MEDICAL_STATE[r.state].text, r.decidedBy ?? '', r.decidedAt ? fmt.dayOf(r.decidedAt) : '', r.comment ?? '', r.dates.filter((x) => x.was).map((x) => `${fmt.date(x.date)}: ${x.was!.code}`).join(', ')]),
  ];
  const title = { refuse: 'Refuse the medical leave', cancel: 'Cancel approved medical leave', comment: 'Comment' } as const;

  return (
    <>
      <ListHeader title="Medical Leave" subtitle="Reported by the sites or recorded by HR. Approved medical leave is written on the register." search={typed} onSearch={setTyped}
        onAdd={mayReport ? () => setAdding(true) : undefined} addLabel="Record medical leave" tools={<ExportButtons name="Medical leave" disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<>
          {tabs}
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as Status)}>{(['all', ...MEDICAL_STATUSES] as const).map((s) => <option key={s} value={s}>{SHOW[s]}</option>)}</select>
          <select aria-label="Labor or staff" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Labor and staff</option><option value="staff">Staff</option><option value="labor">Labor</option></select>
          {!scoped && manySites && <select aria-label="Site" value={siteId} onChange={(e) => setSiteId(e.target.value)}><option value="">All sites</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
          <label className="from-to">From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="from-to">To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        </>} />
      <PrintHead title="Medical Leave" details={[SHOW[status], category === 'labor' ? 'Labor' : category === 'staff' ? 'Staff' : '', siteName, dates, q && `Filter: ${q}`, !all && pages > 1 && `page ${page} of ${pages}`]} />
      {!noting && <ErrorText error={act.error ?? attach.error ?? lookError} />}
      <input ref={picker} type="file" hidden accept="image/*,application/pdf" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && attachTo) attach.mutate({ row: attachTo, file: f }); }} />

      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list transfers">
          <thead><tr><th>Name</th><th>Days</th>{manySites && <th>Site</th>}<th>Note</th><th>Reported by</th><th>Certificate</th><th>Status</th>{buttons && <th className="no-print" aria-label="Buttons" />}</tr></thead>
          <tbody>{rows.map((r) => {
            const s = MEDICAL_STATE[r.state], replaced = r.dates.filter((x) => x.was), uses = r.dates.filter((x) => x.usesLeave).length;
            const blocked = r.certificateNeeded && !r.certificate;
            return (
              <tr key={r.id} className={r.id === opened ? 'row-opened' : undefined}>
                <td className="card-title"><span className="cell-main">{r.employee.name}</span><div className="cell-sub"><span className="code">{r.employee.number}</span></div></td>
                <td data-label="Days"><span className="nowrap">{when(r)}</span>
                  <div className="cell-sub">{days(r.days)}, {r.paidDays === r.days ? 'paid' : r.paidDays ? `${r.paidDays} paid` : 'not paid'}{uses > 0 && `, ${uses} from ordinary leave`}</div></td>
                {manySites && <td data-label="Site">{r.site.name}</td>}
                <td data-label="Note" dir="auto">{r.note}</td>
                <td data-label="Reported by">{r.reportedBy}{r.fromPhone && <span className="muted" title="From the phone"> <Icon name="Smartphone" size={14} /></span>}<div className="cell-sub">{fmt.dayOf(r.reportedAt)}</div></td>
                <td data-label="Certificate">
                  {r.certificate ? <button type="button" className="link" onClick={() => look(r)}>{r.certificate.mime === 'application/pdf' ? 'PDF' : 'Photo'}, {fileSize(r.certificate.size)}</button>
                    : r.certificateNeeded ? <span className="text-danger">Needed</span> : <span className="muted">None</span>}
                </td>
                <td data-label="Status">
                  <Badge tone={s.tone}>{s.text}</Badge>{r.decidedBy && <div className="cell-sub">{r.own ? 'by whoever reported it' : `by ${r.decidedBy}`}</div>}
                  {r.comment && <div className="cell-sub" dir="auto">{r.commentBy}: {r.comment}</div>}{r.needsOther && <div className="cell-sub">Someone else must approve it</div>}
                  {replaced.length > 0 && r.state === 'approved' && <div className="cell-sub" title={replaced.map((x) => `${fmt.date(x.date)}: ${x.was!.code}`).join(', ')}>Replaced {replaced.length === 1 ? '1 mark' : `${replaced.length} marks`}</div>}
                </td>
                {buttons && <td className="no-print"><div className="row-buttons">
                  {r.mayDecide && !r.needsOther && <button type="button" className="btn small primary" disabled={act.isPending || blocked} title={blocked ? 'Add the certificate first' : undefined} onClick={() => void approve(r)}>Approve</button>}
                  {r.mayDecide && !r.needsOther && <button type="button" className="btn small" disabled={act.isPending} onClick={() => open('refuse', r)}>Refuse</button>}
                  {r.mayComment && <button type="button" className="btn small" disabled={act.isPending} onClick={() => open('comment', r)}>Comment</button>}
                  {r.mayAttach && <button type="button" className="btn small" disabled={attach.isPending} onClick={() => { attach.reset(); setAttachTo(r); picker.current?.click(); }}>{r.certificate ? 'Other certificate' : 'Add certificate'}</button>}
                  {r.mayCancel && r.state === 'pending' && (!r.mayDecide || r.needsOther) && <button type="button" className="btn small" disabled={act.isPending} onClick={() => void withdraw(r)}>Withdraw</button>}
                  {r.mayCancel && r.state === 'approved' && <button type="button" className="btn small" disabled={act.isPending} onClick={() => open('cancel', r)}>Cancel</button>}
                </div></td>}
              </tr>
            );
          })}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!d && !d.rows.length} emptyText={q || siteId || scoped || category || dates || status !== 'all' ? 'No medical leave matches.' : 'No medical leave yet. The sites report it from their phones, or press Record medical leave.'} />
      </div>
      {d && d.total > 0 && <Pager total={d.total} one="medical leave" many="medical leaves" page={page} pages={all ? 1 : pages} onPage={setPage} />}

      {adding && <MedicalForm onClose={() => setAdding(false)} />}
      <FormDialog open={!!noting} onClose={() => { setNoting(null); act.reset(); }} title={noting ? title[noting.kind] : ''}
        subtitle={noting && `${noting.row.employee.name}, ${when(noting.row)}`} submitLabel={noting?.kind === 'cancel' ? 'Cancel medical leave' : noting?.kind === 'refuse' ? 'Refuse' : 'Save comment'} cancelLabel="Back"
        busy={act.isPending} error={act.error} doneText={false} onSubmit={() => noting && act.mutate({ kind: noting.kind, row: noting.row, note: noting.note })}>
        {noting && <>
          {noting.kind === 'cancel' && <p>Its marks come off the register. Where a mark was replaced, the old one comes back.</p>}
          <Field label={noting.kind === 'cancel' ? 'Reason' : 'Comment'} hint={noting.kind === 'cancel' ? undefined : 'Whoever reported it sees it and is told.'} span="full" needed={noting.kind === 'comment'}>
            <input dir="auto" value={noting.note} maxLength={500} onChange={(e) => setNoting({ ...noting, note: e.target.value })} /></Field>
        </>}
      </FormDialog>
    </>
  );
}
