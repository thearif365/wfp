import { useMutation, useQueryClient } from '@tanstack/react-query';
import { meaningOf, STATUS_FOR, STATUS_MEANINGS, type AttendanceStatus, type StatusFor, type StatusMeaning } from '@wfp/shared';
import { useState } from 'react';
import { CodeInput } from '@/components/CodeInput';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, Field, FormDialog, FormGrid, ListHeader, TableState, Toggle } from '@/components/ui';
import { del, post, put } from '@/lib/api';
import { STATUSES, useStatuses } from '@/lib/calendar';
import { initialsCode } from '@/lib/codes';
import { confirmDelete } from '@/lib/confirm';
import { useOpenParam } from '@/lib/useOpenParam';

interface Form { id?: string; code: string; name: string; nameUr: string; meaning: StatusMeaning; category: StatusFor; isActive: boolean; sort: string }
const forWords = (c: StatusFor) => STATUS_FOR.find((x) => x.value === c)!.label;

/** Setup → Attendance Statuses: what can be picked for a day, with the mark on the register and the Urdu name. */
export function StatusesPage() {
  const qc = useQueryClient();
  const data = useStatuses();
  const [find, setFind] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const may = !!data.data?.mayChange;
  const close = () => { setForm(null); save.reset(); remove.reset(); };
  const done = () => { close(); void qc.invalidateQueries({ queryKey: ['attendance-statuses'] }); };
  const save = useMutation({
    mutationFn: ({ id, ...f }: Form) => { const body = { ...f, sort: f.sort.trim() ? Number(f.sort) : undefined }; return id ? put(`${STATUSES}/${id}`, body) : post(STATUSES, body); },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: (id: string) => del(`${STATUSES}/${id}`), onSuccess: done });
  const openRow = (s: AttendanceStatus) => setForm({ id: s.id, code: s.code, name: s.name, nameUr: s.nameUr ?? '', meaning: s.meaning, category: s.category, isActive: s.isActive, sort: String(s.sort) });
  useOpenParam(data.data?.rows, openRow);

  const q = find.trim().toLowerCase();
  const rows = (data.data?.rows ?? []).filter((s) => !q || `${s.code} ${s.name} ${s.nameUr ?? ''} ${meaningOf(s.meaning)?.label}`.toLowerCase().includes(q));
  const set = (p: Partial<Form>) => form && setForm({ ...form, ...p });
  const excel = () => [['Mark', 'Name', 'Name in Urdu', 'Meaning', 'Used for', 'Status'], ...rows.map((s) => [s.code, s.name, s.nameUr ?? '', meaningOf(s.meaning)!.label, forWords(s.category), s.isActive ? 'Active' : 'Switched off'])];

  return (
    <div className="report-page">
      <ListHeader title="Attendance Statuses" subtitle="What can be picked for a day of attendance. Rename them or add your own; the meaning decides about pay." search={find} onSearch={setFind} addLabel="Add status"
        onAdd={may ? () => setForm({ code: '', name: '', nameUr: '', meaning: 'present', category: 'both', isActive: true, sort: '' }) : undefined} tools={<ExportButtons disabled={!rows.length} rows={excel} />}
        filters={<span className="list-count">{data.data && `${rows.length} ${rows.length === 1 ? 'status' : 'statuses'}`}</span>} />
      <PrintHead title="Attendance Statuses" details={[q && `Filter: ${find.trim()}`]} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards">
          <thead><tr><th>Name</th><th>Mark</th><th>Name in Urdu</th><th>Meaning</th><th>Used for</th><th>Status</th></tr></thead>
          <tbody>{rows.map((s) => (
            <tr key={s.id} className="clickable" onClick={() => openRow(s)}>
              <td className="card-title"><span className="cell-main">{s.name}</span></td>
              <td data-label="Mark"><span className="code">{s.code}</span></td>
              <td data-label="Name in Urdu">{s.nameUr ? <bdi lang="ur">{s.nameUr}</bdi> : <span className="muted">-</span>}</td>
              <td data-label="Meaning">{meaningOf(s.meaning)!.label}<div className="cell-sub">{meaningOf(s.meaning)!.about}</div></td>
              <td data-label="Used for">{forWords(s.category)}</td>
              <td data-label="Status">{s.isActive ? <Badge tone="ok">Active</Badge> : <Badge>Switched off</Badge>}</td>
            </tr>
          ))}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!data.data && !rows.length} emptyText="No statuses match." />
      </div>

      <FormDialog open={!!form} onClose={close} title={form?.id ? form.name || 'Status' : 'Add status'} readOnly={!may} busy={save.isPending} error={save.error ?? remove.error} onSubmit={() => form && save.mutate(form)}
        extraButtons={may && form?.id && <button type="button" className="btn danger" onClick={() => void confirmDelete(`Delete "${form.name}"?`, () => remove.mutateAsync(form.id!))}>Delete</button>}>
        {form && <fieldset className="plain" disabled={!may}>
          <FormGrid>
            <Field label="Name" needed><input value={form.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} /></Field>
            <Field label="Mark" needed hint="1 to 4 letters or digits, shown on the register"><CodeInput maxLength={4} value={form.code} onChange={(v) => set({ code: v.toUpperCase() })} suggestion={form.id ? undefined : initialsCode(form.name, data.data?.rows.map((r) => r.code) ?? []).slice(0, 4)} /></Field>
            <Field label="Name in Urdu" hint="For the timekeeper screens"><input dir="rtl" lang="ur" value={form.nameUr} maxLength={60} onChange={(e) => set({ nameUr: e.target.value })} /></Field>
            <Field label="Meaning" hint={form.id ? 'Cannot change: earlier days would be paid differently.' : meaningOf(form.meaning)!.about}>
              <select value={form.meaning} disabled={!!form.id} onChange={(e) => set({ meaning: e.target.value as StatusMeaning })}>{STATUS_MEANINGS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select></Field>
            <Field label="Used for"><select value={form.category} onChange={(e) => set({ category: e.target.value as StatusFor })}>{STATUS_FOR.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>
            <Field label="Order" hint="Lower numbers come first"><input className="num-input" inputMode="numeric" value={form.sort} onChange={(e) => set({ sort: e.target.value })} /></Field>
            <div className="field" style={{ gridColumn: '1 / -1' }}><Toggle checked={form.isActive} disabled={!may} onChange={(v) => set({ isActive: v })} text={form.isActive ? 'Active' : 'Switched off (hidden from new entries)'} /></div>
          </FormGrid>
        </fieldset>}
      </FormDialog>
    </div>
  );
}
