import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { can, type LeavePreview, type LeaveRow } from '@wfp/shared';
import { useState } from 'react';
import { PersonPicker } from '@/components/PersonPicker';
import { Field, FormDialog } from '@/components/ui';
import { post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useStatuses } from '@/lib/calendar';
import type { EmployeeRow } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { days, LEAVE } from '@/lib/leave';
import { toast } from '@/lib/toast';

/** Asking for leave for one person. What counts is worked out on the server as it is typed, with the same rules as when it is decided. */
export function LeaveForm({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const { me } = useAuth();
  const statuses = useStatuses();
  const [person, setPerson] = useState<EmployeeRow | null>(null);
  const [statusId, setStatusId] = useState('');
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [wrong, setWrong] = useState('');
  const allowed = me!.sites.filter((s) => can(me!, 'leave', 'edit', s.id)).map((s) => s.id);
  const kinds = (statuses.data?.rows ?? []).filter((s) => s.isActive && (s.meaning === 'paid_leave' || s.meaning === 'unpaid_leave') && (!person || s.category === 'both' || s.category === person.category));
  const kind = kinds.find((s) => s.id === statusId) ?? kinds[0];
  const asked = person && kind && from && to && from <= to ? { employeeId: person.id, statusId: kind.id, from, to } : null;
  const preview = useQuery({ queryKey: ['leave', 'preview', asked], enabled: !!asked, queryFn: () => post<LeavePreview>(`${LEAVE}/preview`, asked!), retry: false });
  const p = asked ? preview.data : undefined;
  const send = useMutation({
    mutationFn: () => post<LeaveRow>(LEAVE, { ...asked!, reason }),
    onSuccess: (r) => { toast(r.state === 'approved' ? 'Approved. The leave is on the register.' : 'Asked. It waits for approval.'); void qc.invalidateQueries({ queryKey: ['leave'] }); void qc.invalidateQueries({ queryKey: ['attendance'] }); onClose(); },
  });
  const submit = () => {
    const bad = !person ? 'Pick the person.' : !kind ? 'Pick the kind of leave.' : !from || !to ? 'Pick the first and last day.' : to < from ? 'The last day is before the first day.' : p?.problem ?? (!reason.trim() ? 'Write the reason.' : '');
    setWrong(bad);
    if (!bad) send.mutate();
  };
  const left = p?.days.filter((d) => !d.counted) ?? [];
  return (
    <FormDialog open onClose={onClose} title="Ask for leave" submitLabel="Ask for leave" busy={send.isPending} error={wrong ? new Error(wrong) : send.error ?? (asked ? preview.error : null)} onSubmit={submit}>
      <PersonPicker person={person} onPick={(e) => { setPerson(e); setWrong(''); }} allowed={allowed} needed />
      <Field label="Kind of leave" needed>
        <select value={kind?.id ?? ''} onChange={(e) => setStatusId(e.target.value)}>{kinds.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</select>
      </Field>
      <Field label="First day" needed><input type="date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }} /></Field>
      <Field label="Last day" needed><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></Field>
      <Field label="Reason" span="full" needed><input dir="auto" value={reason} maxLength={250} onChange={(e) => { setWrong(''); setReason(e.target.value); }} /></Field>
      {p && !p.problem && (
        <div className="leave-preview" style={{ gridColumn: '1 / -1' }} aria-live="polite">
          <p><strong>{days(p.counted)} of leave.</strong>{p.unpaid > 0 && kind?.meaning === 'paid_leave' && <> {days(p.paid)} paid; {days(p.unpaid)} over the allowance {p.unpaid === 1 ? 'becomes' : 'become'} unpaid leave.</>}</p>
          {p.left !== null && <p className="muted">Paid leave left in the first month, before this leave: {days(p.left)}.</p>}
          {left.length > 0 && <p className="muted">Not counted: {left.map((d) => `${fmt.date(d.date)} (${d.holiday})`).join(', ')}.</p>}
          {p.replaces > 0 && <p className="alert warn">{p.replaces === 1 ? '1 day is' : `${p.replaces} days are`} already marked on the register. Approved, the leave replaces {p.replaces === 1 ? 'that mark' : 'those marks'}; the log keeps the old ones.</p>}
        </div>
      )}
      {p?.problem && <p className="alert warn" style={{ gridColumn: '1 / -1' }}>{p.problem}</p>}
    </FormDialog>
  );
}
