import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { can, type MedicalPage, type MedicalPreview, type MedicalRow } from '@wfp/shared';
import { useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { Badge, ErrorText, PageHeader, Segmented } from '@/components/ui';
import { get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { askConfirm } from '@/lib/confirm';
import { EMPLOYEES, type EmployeePage, type EmployeeRow } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { Speaks, useLanguage, useUrduAllowed, type Language } from '@/lib/language';
import { MEDICAL, MEDICAL_STATE, MEDICAL_WORDS, type MedicalWords } from '@/lib/medical';
import { noConnection } from '@/lib/offline';
import { toast } from '@/lib/toast';
import { useWorkSite } from '@/lib/workSite';
import { lookAt, sendCertificate } from './MedicalPage';

/** What went wrong, in the screen's language where it is about the signal; the server's own words stay English. */
function Trouble({ error, w }: { error: unknown; w: MedicalWords }) {
  if (!error) return null;
  return noConnection(error) ? <div className="alert danger" role="alert">{w.noSignal}</div> : <div lang="en" dir="ltr"><ErrorText error={error} /></div>;
}

/**
 * The timekeeper's medical leave screen: phone first, big buttons, English or Urdu. Report who is ill, with a photo of the
 * certificate; see what HR decided and said. Needs a signal: it is not kept on the phone like the register.
 */
export function PhoneMedical() {
  const { me } = useAuth();
  const [lang, setLang] = useLanguage();
  const urdu = useUrduAllowed();
  const w = MEDICAL_WORDS[lang];
  const [reporting, setReporting] = useState(false);
  const mayReport = me!.sites.some((s) => can(me!, 'medical', 'edit', s.id));
  return (
    <Speaks lang={lang} className="report-page phone-medical">
      <PageHeader title={w.title} subtitle={w.intro}
        actions={urdu ? <Segmented<Language> label="Language" value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'ur', label: 'اردو' }]} /> : undefined} />
      {reporting ? <Report w={w} onDone={() => setReporting(false)} />
        : mayReport && <button type="button" className="btn primary big-button" onClick={() => setReporting(true)}><Icon name="Stethoscope" /> {w.report}</button>}
      <Reported w={w} lang={lang} />
    </Speaks>
  );
}

function Report({ w, onDone }: { w: MedicalWords; onDone: () => void }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const { me } = useAuth();
  const [work] = useWorkSite();
  const sites = me!.sites.filter((s) => can(me!, 'medical', 'edit', s.id));
  const [siteId, setSiteId] = useState(sites.find((s) => s.id === work)?.id ?? sites[0]?.id ?? '');
  const [find, setFind] = useState('');
  const [person, setPerson] = useState<EmployeeRow | null>(null);
  const today = fmt.today();
  const [from, setFrom] = useState(today), [to, setTo] = useState(today);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [wrong, setWrong] = useState('');
  const camera = useRef<HTMLInputElement>(null);

  const people = useQuery({ queryKey: ['employees', 'site', siteId], enabled: !!siteId, queryFn: () => get<EmployeePage>(`${EMPLOYEES}?${new URLSearchParams({ siteId, pageSize: '500' })}`) });
  const q = find.trim().toLowerCase();
  const hits = (people.data?.rows ?? []).filter((e) => !q || e.name.toLowerCase().includes(q) || e.number.toLowerCase().includes(q)).slice(0, q ? 12 : 8);
  const asked = person && from && to && from <= to ? { employeeId: person.id, from, to } : null;
  const preview = useQuery({ queryKey: ['medical', 'preview', asked], enabled: !!asked, queryFn: () => post<MedicalPreview>(`${MEDICAL}/preview`, asked!), retry: false });
  const p = asked ? preview.data : undefined;

  const send = useMutation({
    mutationFn: async () => {
      const r = await post<MedicalRow>(MEDICAL, { ...asked!, note, fromPhone: true });
      if (!photo) return { r, photo: true };
      try { return { r: await sendCertificate(r.id, photo), photo: true }; } catch { return { r, photo: false }; }
    },
    onSuccess: ({ r, photo: ok }) => {
      toast(!ok ? w.photoFailed : r.state === 'approved' ? w.sentOnRegister : w.sent);
      void qc.invalidateQueries({ queryKey: ['medical'] }); void qc.invalidateQueries({ queryKey: ['attendance'] });
      onDone();
    },
  });
  const submit = () => {
    const bad = !person ? w.pickWho : !from || !to || to < from ? w.pickDays : !note.trim() ? w.writeNote : '';
    setWrong(bad);
    if (!bad && !p?.problem) send.mutate();
  };

  return (
    <form className="panel phone-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {sites.length > 1 && <label className="field"><span className="field-label">{w.site}</span>
        <select value={siteId} onChange={(e) => { setSiteId(e.target.value); setPerson(null); }}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
      <div className="field" role="group" aria-label={w.who}>
        <span className="field-label">{w.who}</span>
        {person
          ? <div className="picked-person"><span>{person.name} <span className="muted">{person.number}</span></span><button type="button" className="link" onClick={() => { setPerson(null); setFind(''); }}>{w.other}</button></div>
          : <>
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={w.find} aria-label={w.find} />
            <div className="person-hits">
              {hits.map((e) => <button key={e.id} type="button" onClick={() => { setPerson(e); setWrong(''); }}><span>{e.name}</span><span className="cell-sub">{e.number} · {e.designation.name}</span></button>)}
              {people.data && !hits.length && <p className="muted small">{w.nobody}</p>}
            </div>
          </>}
      </div>
      <div className="two-dates">
        <label className="field"><span className="field-label">{w.from}</span><input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} /></label>
        <label className="field"><span className="field-label">{w.to}</span><input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <label className="field"><span className="field-label">{w.note}</span><textarea dir="auto" rows={3} value={note} maxLength={500} onChange={(e) => { setNote(e.target.value); setWrong(''); }} /></label>
      <div className="field">
        <span className="field-label">{w.photo}</span>
        <input ref={camera} type="file" hidden accept="image/*,application/pdf" capture="environment" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        <button type="button" className="btn big-button" onClick={() => camera.current?.click()}><Icon name="Camera" /> {photo ? w.changePhoto : w.takePhoto}</button>
        {photo ? <span className="muted small" dir="ltr">{photo.name}</span> : <span className="muted small">{w.photoHint}</span>}
      </div>
      {p && !p.problem && (
        <div className="leave-preview" aria-live="polite">
          <p><strong>{w.counted(p.counted)}</strong> {p.paid ? w.paid(p.paid) : w.unpaid}</p>
          {p.certificateNeeded && !photo && <p className="alert warn">{w.needed}</p>}
        </div>
      )}
      {p?.problem && <p className="alert warn" lang="en" dir="ltr">{p.problem}</p>}
      {wrong && <p className="alert danger" role="alert">{wrong}</p>}
      <Trouble error={send.error ?? (asked ? preview.error : null)} w={w} />
      <div className="phone-buttons">
        <button type="submit" className="btn primary big-button" disabled={send.isPending || !!p?.problem}>{send.isPending ? w.sending : w.send}</button>
        <button type="button" className="btn big-button" onClick={onDone}>{w.back}</button>
      </div>
    </form>
  );
}

function Reported({ w, lang }: { w: MedicalWords; lang: Language }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const list = useQuery({ queryKey: ['medical', 'phone'], queryFn: () => get<MedicalPage>(`${MEDICAL}?status=all&pageSize=30`) });
  const [attachTo, setAttachTo] = useState<string | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const attach = useMutation({
    mutationFn: (x: { id: string; file: File }) => sendCertificate(x.id, x.file),
    onSuccess: () => { toast(w.photoSent); void qc.invalidateQueries({ queryKey: ['medical'] }); },
  });
  const withdraw = useMutation({
    mutationFn: (id: string) => post<MedicalRow>(`${MEDICAL}/${id}/cancel`, {}),
    onSuccess: () => { toast(w.withdrawn); void qc.invalidateQueries({ queryKey: ['medical'] }); },
  });
  const [lookError, setLookError] = useState<unknown>(null);
  const rows = list.data?.rows ?? [];
  const when = (r: MedicalRow) => (r.from === r.to ? fmt.date(r.from) : `${fmt.date(r.from)} – ${fmt.date(r.to)}`);
  return (
    <section className="phone-reported">
      <h2>{w.yours}</h2>
      <input ref={camera} type="file" hidden accept="image/*,application/pdf" capture="environment"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && attachTo) attach.mutate({ id: attachTo, file: f }); }} />
      <Trouble error={list.error ?? attach.error ?? withdraw.error ?? lookError} w={w} />
      {list.data && !rows.length && <p className="muted">{w.none}</p>}
      <ul className="phone-list-cards">
        {rows.map((r) => {
          const s = MEDICAL_STATE[r.state];
          return (
            <li key={r.id} className="panel">
              <div className="row-between"><strong>{r.employee.name}</strong><Badge tone={s.tone}>{lang === 'ur' ? s.ur : s.text}</Badge></div>
              <div className="muted"><span dir="ltr">{when(r)}</span> · {r.employee.number}</div>
              <p dir="auto">{r.note}</p>
              {r.comment && <p className="alert"><strong>{w.comment}:</strong> <bdi>{r.comment}</bdi></p>}
              <div className="muted small">{w.reportedBy(r.reportedBy)}</div>
              <div className="row-buttons">
                <span className="small">{w.certificate}: {r.certificate ? w.added : r.certificateNeeded ? <span className="text-danger">{w.missing}</span> : '—'}</span>
                {r.certificate && <button type="button" className="btn small" onClick={() => { setLookError(null); void lookAt(r).catch(setLookError); }}>{w.look}</button>}
                {r.mayAttach && !r.certificate && <button type="button" className="btn small" disabled={attach.isPending} onClick={() => { setAttachTo(r.id); camera.current?.click(); }}><Icon name="Camera" size={16} /> {w.addPhoto}</button>}
                {r.mayCancel && r.state === 'pending' && <button type="button" className="btn small" disabled={withdraw.isPending}
                  onClick={async () => { if (await askConfirm({ text: w.askWithdraw, ok: w.yes, cancel: w.back })) withdraw.mutate(r.id); }}>{w.withdraw}</button>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
