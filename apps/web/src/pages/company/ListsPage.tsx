import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LIST_KINDS, type ListExtraField } from '@wfp/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CodeInput } from '@/components/CodeInput';
import { listCode } from '@/lib/codes';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, Field, FormDialog, FormGrid, ListHeader, Segmented, TableState, Toggle } from '@/components/ui';
import { del, post, put } from '@/lib/api';
import { useList, type ListEntry } from '@/lib/lists';
import { confirmDelete } from '@/lib/confirm';

interface Form { id?: string; code: string; name: string; isActive: boolean; sort: string; extra: Record<string, unknown> }

/** Setup → Lists (Super Administrator): every company list in one place. Pick a list, then add, change or delete entries. */
export function ListsPage() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const kindKey = params.get('kind') ?? LIST_KINDS[0]!.key;
  const kind = LIST_KINDS.find((k) => k.key === kindKey) ?? LIST_KINDS[0]!;
  const list = useList(kind.key);
  const [q, setQ] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const fields = kind.extraFields ?? [];

  const close = () => { setForm(null); save.reset(); remove.reset(); };
  const done = () => { close(); qc.invalidateQueries({ queryKey: ['list', kind.key] }); };
  const save = useMutation({
    mutationFn: (f: Form) => {
      const body = { code: f.code, name: f.name, isActive: f.isActive, sort: f.sort ? Number(f.sort) : undefined, extra: f.extra };
      return f.id ? put(`/api/v1/lists/${kind.key}/${f.id}`, body) : post(`/api/v1/lists/${kind.key}`, body);
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: (id: string) => del(`/api/v1/lists/${kind.key}/${id}`), onSuccess: done });

  const t = q.trim().toLowerCase();
  const shown = (list.data ?? []).filter((e) => !t || `${e.code} ${e.name}`.toLowerCase().includes(t));
  const set = (p: Partial<Form>) => form && setForm({ ...form, ...p });
  const setExtra = (key: string, v: unknown) => form && setForm({ ...form, extra: { ...form.extra, [key]: v } });
  const toForm = (e: ListEntry): Form => ({ id: e.id, code: e.code, name: e.name, isActive: e.isActive, sort: String(e.sort ?? ''), extra: { ...(e.extra ?? {}) } });

  const show = (f: ListExtraField, e: ListEntry) => {
    const v = e.extra?.[f.key];
    if (f.type === 'select') return f.options?.find((o) => o.value === v)?.label ?? '-';
    return v === undefined || v === null || v === '' ? '-' : String(v);
  };
  const editor = (f: ListExtraField) => {
    const v = form?.extra[f.key];
    if (f.type === 'select') return <Segmented value={String(v ?? f.options?.[0]?.value ?? '')} options={f.options ?? []} onChange={(x) => setExtra(f.key, x)} label={f.label} />;
    if (f.type === 'number') return <input className="num-input" inputMode="decimal" value={v === undefined || v === null ? '' : String(v)} onChange={(e) => setExtra(f.key, e.target.value)} />;
    return <input value={String(v ?? '')} onChange={(e) => setExtra(f.key, e.target.value)} />;
  };

  const excel = () => [['Name', 'Code', ...fields.map((f) => f.label), 'Status'], ...shown.map((e) => [e.name, e.code, ...fields.map((f) => show(f, e)), e.isActive ? 'Active' : 'Switched off'])];

  return (
    <div className="report-page">
      <ListHeader title="Lists" subtitle="Designations, departments, document types and other choices used across the app." search={q} onSearch={setQ} filters={<span className="list-count">{shown.length} {shown.length === 1 ? 'entry' : 'entries'}</span>} tools={<ExportButtons disabled={!shown.length} rows={excel} />}
        addLabel={`Add to ${kind.name.toLowerCase()}`} onAdd={() => setForm({ code: '', name: '', isActive: true, sort: '', extra: {} })} />
      <PrintHead title={kind.name} details={[q && `Filter: ${q}`]} />
      <div className="lists-layout">
      <nav className="lists-kinds no-print" aria-label="Lists">
        {LIST_KINDS.map((k) => <button key={k.key} type="button" className={k.key === kind.key ? 'on' : undefined} aria-current={k.key === kind.key || undefined} onClick={() => { setQ(''); setParams({ kind: k.key }, { replace: true }); }}>{k.name}</button>)}
      </nav>
      <div className="table-wrap">
        <table className="grid">
          <thead><tr><th>Name</th>{fields.map((f) => <th key={f.key} className={f.type === 'number' ? 'num' : undefined}>{f.label}</th>)}<th>Status</th></tr></thead>
          <tbody>
            {shown.map((e) => (
              <tr key={e.id} className="clickable" onClick={() => setForm(toForm(e))}>
                <td><div className="cell-main">{e.name}</div><div className="cell-sub code">{e.code}</div></td>
                {fields.map((f) => <td key={f.key} className={f.type === 'number' ? 'num' : undefined}>{show(f, e)}</td>)}
                <td>{e.isActive ? <Badge tone="ok">Active</Badge> : <Badge>Switched off</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <TableState loading={list.isLoading} error={list.error} empty={shown.length === 0} emptyText={q ? 'Nothing matches.' : 'This list is empty.'} emptyAdd={!q ? 'Add the first entry' : undefined} />
      </div>
      </div>

      <FormDialog title={form?.id ? form.name || kind.name : `Add to ${kind.name.toLowerCase()}`} open={!!form} onClose={close}
        onSubmit={() => form && save.mutate(form)} busy={save.isPending} error={save.error ?? remove.error}
        extraButtons={form?.id && <button type="button" className="btn danger" onClick={() => void confirmDelete(`Delete "${form.name}"?`, () => remove.mutateAsync(form.id!))}>Delete</button>}>
        {form && (
          <FormGrid cols={2}>
            <Field label="Name" needed><input value={form.name} onChange={(e) => set({ name: e.target.value })} autoFocus /></Field>
            <Field label="Code" hint="Short code, e.g. MASON"><CodeInput maxLength={30} value={form.code} onChange={(v) => set({ code: v.toUpperCase() })} suggestion={form.id ? undefined : listCode(form.name, list.data?.map((e) => e.code) ?? [])} /></Field>
            {fields.map((f) => <Field key={f.key} label={f.label} hint={f.help} span={f.type === 'select' ? 2 : undefined}>{editor(f)}</Field>)}
            <Field label="Order" hint="Lower numbers come first"><input className="num-input" inputMode="numeric" value={form.sort} onChange={(e) => set({ sort: e.target.value })} /></Field>
            <Field label="Status"><Toggle checked={form.isActive} onChange={(v) => set({ isActive: v })} text={form.isActive ? 'Active' : 'Switched off (hidden from new entries)'} /></Field>
          </FormGrid>
        )}
      </FormDialog>
    </div>
  );
}
