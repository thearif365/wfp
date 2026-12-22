import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { can, type MedicalPreview, type MedicalRow } from '@wfp/shared';
import { useState } from 'react';
import { PersonPicker } from '@/components/PersonPicker';
import { Field, FormDialog } from '@/components/ui';
import { post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { EmployeeRow } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { days } from '@/lib/leave';
import { MEDICAL } from '@/lib/medical';
import { toast } from '@/lib/toast';
import { sendCertificate } from './MedicalPage';

/** HR records medical leave for one person, with the certificate if there is one. */
export function MedicalForm({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const { me } = useAuth();
  const [person, setPerson] = useState<EmployeeRow | null>(null);
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [wrong, setWrong] = useState('');
  const allowed = me!.sites.filter((s) => can(me!, 'medical', 'edit', s.id)).map((s) => s.id);
  const asked = person && from && to && from <= to ? { employeeId: person.id, from, to } : null;
  const preview = useQuery({ queryKey: ['medical', 'preview', asked], enabled: !!asked, queryFn: () => post<MedicalPreview>(`${MEDICAL}/preview`, asked!), retry: false });
  const p = asked ? preview.data : undefined;
  const send = useMutation({
    mutationFn: async () => {
      const r = await post<MedicalRow>(MEDICAL, { ...asked!, note });
      return file ? sendCertificate(r.id, file).catch(() => ({ ...r, failed: true })) : r;
    },
    onSuccess: (r) => {
      toast('failed' in r ? 'Recorded, but the certificate could not be added. Add it again from the list.'
        : r.state === 'approved' ? 'Recorded and approved. The medical leave is on the register.' : r.certificateNeeded && !r.certificate ? 'Recorded. It waits for the certificate.' : 'Recorded. It waits for approval.');
      void qc.invalidateQueries({ queryKey: ['medical'] }); void qc.invalidateQueries({ queryKey: ['attendance'] }); void qc.invalidateQueries({ queryKey: ['leave'] });
      onClose();
    },
  });
  const submit = () => {
    const bad = !person ? 'Pick the person.' : !from || !to ? 'Pick the first and last day.' : to < from ? 'The last day is before the first day.' : p?.problem ?? (!note.trim() ? 'Write what is wrong, or what the doctor said.' : '');
    setWrong(bad);
    if (!bad) send.mutate();
  };
  const left = p?.days.filter((d) => !d.counted) ?? [];
  return (
    <FormDialog open onClose={onClose} title="Record medical leave" submitLabel="Record" busy={send.isPending} error={wrong ? new Error(wrong) : send.error ?? (asked ? preview.error : null)} onSubmit={submit}>
      <PersonPicker person={person} onPick={(e) => { setPerson(e); setWrong(''); }} allowed={allowed} needed />
      <Field label="First day" needed><input type="date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }} /></Field>
      <Field label="Last day" needed><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></Field>
      <Field label="What is wrong" hint="What the doctor said, or what the site was told." span="full" needed><input dir="auto" value={note} maxLength={500} onChange={(e) => { setWrong(''); setNote(e.target.value); }} /></Field>
      <Field label="Medical certificate" hint={p?.certificateNeeded ? 'Needed for this medical leave. It can also be added later.' : 'A photo or a PDF, if there is one.'} span="full">
        <input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
      {p && !p.problem && (
        <div className="leave-preview" style={{ gridColumn: '1 / -1' }} aria-live="polite">
          <p><strong>{days(p.counted)} of medical leave.</strong> {p.paid === p.counted ? 'All paid.' : p.paid ? `${days(p.paid)} paid, the rest not.` : 'Not paid.'}
            {p.usesLeave > 0 && <> {days(p.usesLeave)} also {p.usesLeave === 1 ? 'uses' : 'use'} up ordinary paid leave.</>}</p>
          {left.length > 0 && <p className="muted">Not counted: {left.map((d) => `${fmt.date(d.date)} (${d.holiday})`).join(', ')}.</p>}
          {p.replaces > 0 && <p className="alert warn">{p.replaces === 1 ? '1 day is' : `${p.replaces} days are`} already marked on the register. Approved, the medical leave replaces {p.replaces === 1 ? 'that mark' : 'those marks'}; the log keeps the old ones.</p>}
        </div>
      )}
      {p?.problem && <p className="alert warn" style={{ gridColumn: '1 / -1' }}>{p.problem}</p>}
    </FormDialog>
  );
}
