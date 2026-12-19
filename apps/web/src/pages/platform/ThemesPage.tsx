import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { THEME_TOKEN_KEYS } from '@wfp/shared';
import { useState } from 'react';
import { CodeInput } from '@/components/CodeInput';
import { dashKey } from '@/lib/codes';
import { Badge, Field, FormDialog, FormGrid, FormSection, ListHeader, TableState, Toggle } from '@/components/ui';
import { del, get, post, put } from '@/lib/api';
import { useOpenParam } from '@/lib/useOpenParam';
import { confirmDelete } from '@/lib/confirm';

interface Theme { id: string; key: string; name: string; tokens: Record<string, string>; sort: number; isActive: boolean }
type Form = Omit<Theme, 'id'> & { id?: string };

const TOKEN_LABELS: Record<string, string> = {
  bg: 'Page background', surface: 'Sidebar and headers', text: 'Text', muted: 'Secondary text',
  border: 'Lines', accent: 'Buttons and links', accentText: 'Text on buttons', danger: 'Warnings', nav: 'Menu (Modern view)',
};

/** Platform owner: the colour themes users can pick. */
export function ThemesPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const list = useQuery({ queryKey: ['platform-themes'], queryFn: () => get<Theme[]>('/api/v1/platform/themes') });
  const rows = list.data?.filter((t) => !q || `${t.name} ${t.key}`.toLowerCase().includes(q.toLowerCase()));
  useOpenParam(list.data, (t) => setForm({ ...t }));

  const close = () => { setForm(null); save.reset(); remove.reset(); };
  const done = () => { close(); qc.invalidateQueries({ queryKey: ['platform-themes'] }); qc.invalidateQueries({ queryKey: ['themes'] }); };
  const save = useMutation({ mutationFn: (f: Form) => (f.id ? put(`/api/v1/platform/themes/${f.id}`, f) : post('/api/v1/platform/themes', f)), onSuccess: done });
  const remove = useMutation({ mutationFn: (id: string) => del(`/api/v1/platform/themes/${id}`), onSuccess: done });
  const openNew = () => setForm({ key: '', name: '', sort: list.data?.length ?? 0, isActive: true, tokens: { ...(list.data?.[0]?.tokens ?? {}) } });
  const setToken = (k: string, v: string) => form && setForm({ ...form, tokens: { ...form.tokens, [k]: v } });

  return (
    <div>
      <ListHeader title="Themes" subtitle="Colour themes users can pick on their profile." search={q} onSearch={setQ} filters={<span className="list-count">{rows?.length ?? 0} {rows?.length === 1 ? 'theme' : 'themes'}</span>} onAdd={openNew} addLabel="Add theme" />
      <div className="table-wrap">
        <table className="grid">
          <thead><tr><th>Theme</th><th>Colours</th><th className="num">Order</th><th>Status</th></tr></thead>
          <tbody>
            {rows?.map((t) => (
              <tr key={t.id} className="clickable" onClick={() => setForm({ ...t })}>
                <td><div className="cell-main">{t.name}</div><div className="cell-sub code">{t.key}</div></td>
                <td>{THEME_TOKEN_KEYS.map((k) => <span key={k} className="dot" style={{ background: t.tokens[k] }} title={TOKEN_LABELS[k]} />)}</td>
                <td className="num">{t.sort}</td>
                <td>{t.isActive ? <Badge tone="ok">Shown</Badge> : <Badge>Hidden</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <TableState loading={list.isLoading} error={list.error} empty={rows?.length === 0} />
      </div>

      <FormDialog size="lg" parts title={form?.id ? form.name || 'Edit theme' : 'Add theme'} open={!!form} onClose={close}
        onSubmit={() => form && save.mutate(form)} busy={save.isPending} error={save.error ?? remove.error}
        extraButtons={form?.id && <button type="button" className="btn danger" onClick={() => void confirmDelete('Delete this theme?', () => remove.mutateAsync(form.id!))}>Delete</button>}>
        {form && (
          <>
            <FormSection title="Theme">
              <FormGrid cols={4}>
                <Field label="Name" needed span={2}><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
                <Field label="Key" needed hint="e.g. ocean-blue"><CodeInput maxLength={30} value={form.key} onChange={(key) => setForm({ ...form, key })} suggestion={form.id ? undefined : dashKey(form.name, list.data?.map((t) => t.key) ?? [])} /></Field>
                <Field label="Order"><input type="number" value={form.sort} onChange={(e) => setForm({ ...form, sort: Number(e.target.value) })} /></Field>
                <Field label="Shown to users"><Toggle checked={form.isActive} onChange={(v) => setForm({ ...form, isActive: v })} text={form.isActive ? 'Yes' : 'No'} /></Field>
              </FormGrid>
            </FormSection>
            <FormSection title="Colours">
              <FormGrid cols={3}>
                {THEME_TOKEN_KEYS.map((k) => (
                  <Field key={k} label={TOKEN_LABELS[k]}>
                    <span className="color-input">
                      <input type="color" aria-label={TOKEN_LABELS[k]} value={/^#[0-9a-f]{6}$/i.test(form.tokens[k] ?? '') ? form.tokens[k] : '#000000'} onChange={(e) => setToken(k, e.target.value)} />
                      <input value={form.tokens[k] ?? ''} onChange={(e) => setToken(k, e.target.value)} />
                    </span>
                  </Field>
                ))}
                <Field label={TOKEN_LABELS.nav} hint="Empty: a deep shade of the button colour">
                  <span className="color-input">
                    <input type="color" aria-label={TOKEN_LABELS.nav} value={/^#[0-9a-f]{6}$/i.test(form.tokens.nav ?? '') ? form.tokens.nav : '#1f2a22'} onChange={(e) => setToken('nav', e.target.value)} />
                    <input value={form.tokens.nav ?? ''} placeholder="Automatic" onChange={(e) => setToken('nav', e.target.value)} />
                  </span>
                </Field>
              </FormGrid>
              <div className="preview" style={{ background: form.tokens.bg, color: form.tokens.text, borderColor: form.tokens.border }}>
                <span style={{ background: form.tokens.surface, padding: '6px 10px', borderRadius: 8 }}>Sidebar</span>
                <span style={{ background: form.tokens.nav || `color-mix(in srgb, ${form.tokens.accent} 30%, #0c0f0d)`, color: '#f3f5f2', padding: '6px 10px', borderRadius: 8 }}>Modern menu</span>
                <span>Text <span style={{ color: form.tokens.muted }}>· secondary</span></span>
                <span style={{ background: form.tokens.accent, color: form.tokens.accentText, padding: '6px 14px', borderRadius: 999 }}>Button</span>
                <span style={{ color: form.tokens.danger }}>Warning</span>
              </div>
            </FormSection>
          </>
        )}
      </FormDialog>
    </div>
  );
}
