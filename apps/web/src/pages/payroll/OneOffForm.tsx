import { useMutation, useQueryClient } from '@tanstack/react-query';
import { can, type PayAdjustmentRow } from '@wfp/shared';
import { useState } from 'react';
import { Box, PersonPicker } from '@/components/PersonPicker';
import { Field, FormDialog, Segmented } from '@/components/ui';
import { post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { EmployeeRow } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { useList } from '@/lib/lists';
import { PAY_ADJUSTMENTS } from '@/lib/payroll';

type Kind = 'earning' | 'deduction';

/** One amount paid or taken once, in the payroll that holds its day. With `person` the person is fixed (their own page). */
export function OneOffForm({ person: fixed, open, onClose }: { person?: { id: string; name: string; category: string }; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const { me } = useAuth();
  const items = useList('pay_item');
  const [person, setPerson] = useState<EmployeeRow | null>(null);
  const [f, setF] = useState({ kind: 'earning' as Kind, itemId: '', amount: '', forDate: fmt.today(), reason: '' });
  const [wrong, setWrong] = useState('');
  const who = fixed ?? person;
  const allowed = me!.sites.filter((s) => can(me!, 'payroll', 'edit', s.id)).map((s) => s.id);
  const fits = (x: { extra: Record<string, unknown>; isActive: boolean }) => x.isActive && (x.extra.kind === 'deduction') === (f.kind === 'deduction')
    && (!who || !x.extra.category || x.extra.category === 'both' || x.extra.category === who.category);
  const send = useMutation({
    mutationFn: () => post<PayAdjustmentRow>(PAY_ADJUSTMENTS, { employeeId: who!.id, kind: f.kind, itemId: f.itemId || null, amount: Number(f.amount), forDate: f.forDate, reason: f.reason }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['payroll'] }); onClose(); },
  });
  const submit = () => {
    const bad = !who ? 'Pick the person.' : !(Number(f.amount) > 0) ? 'Enter the amount.' : !f.reason.trim() ? 'Write the reason.' : '';
    setWrong(bad);
    if (!bad) send.mutate();
  };
  return (
    <FormDialog open={open} onClose={onClose} title="Add a one-off amount" subtitle={fixed ? fixed.name : undefined} submitLabel="Add" doneText="Saved. The payroll of that day takes it."
      busy={send.isPending} error={wrong ? new Error(wrong) : send.error} onSubmit={submit}>
      {!fixed && <PersonPicker person={person} onPick={(e) => { setPerson(e); setWrong(''); }} allowed={allowed} needed />}
      <Box label="Kind" full><Segmented label="Kind" value={f.kind} onChange={(kind) => setF({ ...f, kind, itemId: '' })} options={[{ value: 'earning', label: 'Paid to them' }, { value: 'deduction', label: 'Taken from them' }]} /></Box>
      <Field label="Amount" needed><input type="number" min="0" step="0.01" value={f.amount} onChange={(x) => { setWrong(''); setF({ ...f, amount: x.target.value }); }} /></Field>
      <Field label="For the payroll of" needed hint="Any day of the pay period it belongs to."><input type="date" value={f.forDate} onChange={(x) => setF({ ...f, forDate: x.target.value })} /></Field>
      <Field label="Item"><select value={f.itemId} onChange={(x) => setF({ ...f, itemId: x.target.value })}><option value="">None</option>{(items.data ?? []).filter(fits).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
      <Field label="Reason" span="full" needed><input dir="auto" value={f.reason} maxLength={250} onChange={(x) => { setWrong(''); setF({ ...f, reason: x.target.value }); }} /></Field>
    </FormDialog>
  );
}
