import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, Field, FormDialog, FormGrid, ListHeader, TableState, Toggle } from '@/components/ui';
import { del, get, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useOpenParam } from '@/lib/useOpenParam';
import { confirmDelete } from '@/lib/confirm';

interface Site { id: string; code: string; name: string; address: string | null; phone: string | null; isActive: boolean }
interface Form { id?: string; code: string; name: string; address: string; phone: string; isActive: boolean }

const toForm = (b: Site): Form => ({ id: b.id, code: b.code, name: b.name, address: b.address ?? '', phone: b.phone ?? '', isActive: b.isActive });

/** Super Administrator: sites and the Head Office. Every record of work belongs to one. */
export function SitesPage() {
  const qc = useQueryClient();
  const { refresh } = useAuth();
  const [q, setQ] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const list = useQuery({ queryKey: ['sites', q], queryFn: () => get<Site[]>(`/api/v1/sites?q=${encodeURIComponent(q)}`) });
  useOpenParam(list.data, (b) => setForm(toForm(b)));

  const close = () => { setForm(null); save.reset(); remove.reset(); };
  const done = () => { close(); qc.invalidateQueries({ queryKey: ['sites'] }); refresh(); };
  const save = useMutation({ mutationFn: (f: Form) => (f.id ? put(`/api/v1/sites/${f.id}`, f) : post('/api/v1/sites', f)), onSuccess: done });
  const remove = useMutation({ mutationFn: (id: string) => del(`/api/v1/sites/${id}`), onSuccess: done });

  return (
    <div>
      <ListHeader title="Sites" subtitle="Construction sites and the Head Office." search={q} onSearch={setQ} addLabel="Add site"
        onAdd={() => setForm({ code: '', name: '', address: '', phone: '', isActive: true })} />
      <div className="table-wrap">
        <table className="grid">
          <thead><tr><th>Site</th><th>Phone</th><th>Address</th><th>Status</th></tr></thead>
          <tbody>
            {list.data?.map((b) => (
              <tr key={b.id} className="clickable" onClick={() => setForm(toForm(b))}>
                <td><div className="cell-main">{b.name}</div><div className="cell-sub code">{b.code}</div></td>
                <td>{b.phone ?? '-'}</td><td>{b.address ?? '-'}</td>
                <td>{b.isActive ? <Badge tone="ok">Active</Badge> : <Badge>Switched off</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <TableState loading={list.isLoading} error={list.error} empty={list.data?.length === 0} />
      </div>

      <FormDialog title={form?.id ? form.name || 'Edit site' : 'Add site'} open={!!form} onClose={close}
        onSubmit={() => form && save.mutate(form)} busy={save.isPending} error={save.error ?? remove.error}
        extraButtons={form?.id && <button type="button" className="btn danger" onClick={() => void confirmDelete('Delete this site?', () => remove.mutateAsync(form.id!))}>Delete</button>}>
        {form && (
          <FormGrid cols={2}>
            <Field label="Code" hint="Used in document numbers, e.g. S01"><input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
            <Field label="Name"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Phone"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="Status"><Toggle checked={form.isActive} onChange={(v) => setForm({ ...form, isActive: v })} text={form.isActive ? 'Active' : 'Switched off'} /></Field>
            <Field label="Address" span="full"><input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          </FormGrid>
        )}
      </FormDialog>
    </div>
  );
}
