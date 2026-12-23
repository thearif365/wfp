import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CORE_MODULES, MODULES, PASSWORD_MAX, PASSWORD_MIN, PLATFORM_ASSIGNED_SETTINGS } from '@wfp/shared';
import { useState } from 'react';
import { CodeInput } from '@/components/CodeInput';
import { initialsCode, loginIdFor } from '@/lib/codes';
import { SettingsFields } from '@/components/SettingsFields';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ChoiceGrid, Field, FormDialog, FormGrid, FormSection, ListHeader, OkText, TableState, Toggle } from '@/components/ui';
import { del, get, post, put } from '@/lib/api';
import type { ThemeRow } from '@/lib/theme';
import { useOpenParam } from '@/lib/useOpenParam';
import { confirmDelete } from '@/lib/confirm';

type Value = string | number | boolean;
interface CompanyRow {
  id: string; code: string; name: string; status: string; enabledModules: string[]; isDemo: boolean;
  address: string | null; phone: string | null; email: string | null;
  settings: Record<string, Value>; siteCount: number; userCount: number;
  owner: { loginId: string; name: string } | null;
}
interface Form {
  id?: string;
  /** New company only. */
  owner: { loginId: string; name: string; password: string }; siteCode: string; siteName: string; start: Start; copyFrom: string;
  code: string; name: string; address: string; phone: string; email: string; status: string; isDemo: boolean;
  enabledModules: string[]; settings: Record<string, Value>;
}

type Start = 'checklist' | 'copy' | 'empty';
const START_OPTIONS: { value: Start; label: string }[] = [
  { value: 'checklist', label: 'Empty, with "Getting ready" on Home' },
  { value: 'copy', label: 'Copy the setup of another company' },
  { value: 'empty', label: 'Empty only' },
];
const PLATFORM_KEYS = PLATFORM_ASSIGNED_SETTINGS.map((s) => s.key);
const MODULE_OPTIONS = MODULES.filter((m) => !CORE_MODULES.includes(m.key)).map((m) => ({ value: m.key, label: m.name, icon: m.icon }));

/** Platform owner: every company, with filter, add, edit, suspend, reset owner password, delete. */
export function CompaniesPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [resetFor, setResetFor] = useState<CompanyRow | null>(null);
  const [newPw, setNewPw] = useState('');
  const [codeOff, setCodeOff] = useState(false);
  const [resetDone, setResetDone] = useState('');
  const list = useQuery({ queryKey: ['companies', q], queryFn: () => get<CompanyRow[]>(`/api/v1/platform/companies?q=${encodeURIComponent(q)}`) });
  const all = useQuery({ queryKey: ['companies', ''], queryFn: () => get<CompanyRow[]>('/api/v1/platform/companies?q=') }); // codes in use, whatever the filter
  const themes = useQuery({ queryKey: ['themes'], queryFn: () => get<ThemeRow[]>('/api/v1/themes') });

  const defaults = useQuery({ queryKey: ['platform-settings'], queryFn: () => get<{ settings: Record<string, Value>; enabledModules: string[] }>('/api/v1/platform/settings') });
  const startAs = String(defaults.data?.settings.newCompanyStart ?? 'checklist') as Start;
  // Copy from: a live company first (its setup is the one in real use), else any.
  const firstSource = () => { const c = all.data ?? []; return (c.find((x) => !x.isDemo) ?? c[0])?.id ?? ''; };
  const noOwner = { owner: { loginId: '', name: '', password: '' }, siteCode: 'HO', siteName: 'Head Office', start: startAs, copyFrom: startAs === 'copy' ? firstSource() : '' };
  // Registry defaults until the platform's own have loaded (Create → Company opens this at once).
  const openNew = () => setForm({
    ...noOwner, code: '', name: '', address: '', phone: '', email: '', status: 'active', isDemo: false,
    enabledModules: defaults.data?.enabledModules ?? MODULES.map((m) => m.key),
    settings: Object.fromEntries(PLATFORM_ASSIGNED_SETTINGS.map((s) => [s.key, defaults.data?.settings[s.key] ?? s.default])),
  });
  const openEdit = (c: CompanyRow) => setForm({
    ...noOwner, id: c.id, code: c.code, name: c.name, address: c.address ?? '', phone: c.phone ?? '', email: c.email ?? '', status: c.status, isDemo: c.isDemo,
    enabledModules: c.enabledModules, settings: Object.fromEntries(PLATFORM_KEYS.map((k) => [k, c.settings[k]])),
  });
  useOpenParam(list.data, openEdit);

  const close = () => { setForm(null); save.reset(); remove.reset(); };
  const save = useMutation({
    mutationFn: (f: Form) => {
      const body = { code: f.code, name: f.name, address: f.address, phone: f.phone, email: f.email, status: f.status, isDemo: f.isDemo, enabledModules: f.enabledModules, settings: f.settings };
      if (f.id) return put(`/api/v1/platform/companies/${f.id}`, body);
      return post('/api/v1/platform/companies', { ...body, owner: f.owner, firstSite: { code: f.siteCode, name: f.siteName }, start: f.start, ...(f.start === 'copy' && f.copyFrom ? { copyFrom: f.copyFrom } : {}) });
    },
    onSuccess: () => { close(); qc.invalidateQueries({ queryKey: ['companies'] }); },
  });
  const remove = useMutation({
    mutationFn: (c: CompanyRow) => del(`/api/v1/platform/companies/${c.id}`),
    onSuccess: () => { close(); qc.invalidateQueries({ queryKey: ['companies'] }); },
  });
  const reset = useMutation({
    mutationFn: () => put<{ loginId: string }>(`/api/v1/platform/companies/${resetFor!.id}/owner-password`, { password: newPw, phoneCodeOff: codeOff }),
    onSuccess: (r) => { setResetDone(`New password set for ${r.loginId}.`); setResetFor(null); setNewPw(''); setCodeOff(false); },
  });

  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const editing = list.data?.find((c) => c.id === form?.id);

  const excel = () => [['Company', 'Code', 'Administrator', 'User ID', 'Sites', 'Users', 'Currency', 'Status', 'Kind'],
    ...(list.data ?? []).map((c) => [c.name, c.code, c.owner?.name ?? '', c.owner?.loginId ?? '', c.siteCount, c.userCount, String(c.settings.currency), c.status === 'active' ? 'Active' : 'Suspended', c.isDemo ? 'Demo' : 'Live'])];

  return (
    <div className="report-page">
      <ListHeader title="Companies" subtitle="Every company on the platform." search={q} onSearch={setQ} filters={<span className="list-count">{list.data?.length ?? 0} {list.data?.length === 1 ? 'company' : 'companies'}</span>} onAdd={openNew} addLabel="Add company" tools={<ExportButtons disabled={!list.data?.length} rows={excel} />} />
      <PrintHead title="Companies" details={[q && `Filter: ${q}`]} />
      {resetDone && <div className="no-print"><OkText>{resetDone}</OkText></div>}
      <div className="table-wrap">
        <table className="grid phone-cards companies">
          <thead><tr><th>Company</th><th>Administrator</th><th className="num">Sites</th><th className="num">Users</th><th>Currency</th><th>Status</th><th className="no-print" /></tr></thead>
          <tbody>
            {list.data?.map((c) => (
              <tr key={c.id} className="clickable" onClick={() => openEdit(c)}>
                <td className="card-title"><div className="cell-main">{c.name}</div><div className="cell-sub code">{c.code}</div></td>
                <td data-label="Administrator">{c.owner ? <><div>{c.owner.name}</div><div className="cell-sub">{c.owner.loginId}</div></> : '-'}</td>
                <td className="num" data-label="Sites">{c.siteCount}</td>
                <td className="num" data-label="Users">{c.userCount}</td>
                <td data-label="Currency">{String(c.settings.currency)}</td>
                <td data-label="Status">{c.status === 'active' ? <Badge tone="ok">Active</Badge> : <Badge tone="danger">Suspended</Badge>}{c.isDemo && <> <Badge tone="warn">Demo</Badge></>}</td>
                <td className="right nowrap row-actions no-print">
                  <button type="button" className="btn small" onClick={(e) => { e.stopPropagation(); setResetDone(''); setResetFor(c); }}>Reset administrator password</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <TableState loading={list.isLoading} error={list.error} empty={list.data?.length === 0} emptyText="No companies yet. Add the first one." />
      </div>

      <FormDialog size="lg" parts title={form?.id ? form.name || 'Edit company' : 'Add company'} subtitle={form?.id ? 'Change details, modules or settings.' : 'Creates the company, its Head Office and its Super Administrator.'}
        open={!!form} onClose={close} onSubmit={() => form && save.mutate(form)} busy={save.isPending} error={save.error ?? remove.error}
        extraButtons={editing && <button type="button" className="btn danger" onClick={() => void confirmDelete(`Delete ${editing.name}? This cannot be undone.`, () => remove.mutateAsync(editing))}>Delete</button>}>
        {form && (
          <>
            <FormSection title="Company">
              <FormGrid cols={3}>
                <Field label="Company name" needed span={2}><input value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
                <Field label="Code" needed hint="Short, e.g. TCL"><CodeInput value={form.code} onChange={(code) => set({ code })} suggestion={form.id ? undefined : initialsCode(form.name, all.data?.map((c) => c.code) ?? [])} /></Field>
                <Field label="Phone"><input value={form.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
                <Field label="Email" span={2}><input type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} /></Field>
                <Field label="Address" span={2}><input value={form.address} onChange={(e) => set({ address: e.target.value })} /></Field>
                <Field label="Status" hint="Suspended: nobody in it can sign in">
                  <select value={form.status} onChange={(e) => set({ status: e.target.value })}><option value="active">Active</option><option value="suspended">Suspended</option></select>
                </Field>
                <Field label="Kind" span={2} hint="Demo: made-up people for practice. How a demo is marked is set on Platform, Settings">
                  <select value={form.isDemo ? 'demo' : 'live'} onChange={(e) => set({ isDemo: e.target.value === 'demo' })}><option value="live">Live company (real people and pay)</option><option value="demo">Demo company (made-up people)</option></select>
                </Field>
              </FormGrid>
            </FormSection>

            {!form.id && (
              <FormSection title="Head Office and administrator" description="The administrator signs in and sets up the rest.">
                <FormGrid cols={3}>
                  <Field label="Head Office code" needed><CodeInput value={form.siteCode} onChange={(v) => set({ siteCode: v.toUpperCase() })} suggestion="HO" /></Field>
                  <Field label="Head Office name" needed span={2}><input value={form.siteName} onChange={(e) => set({ siteName: e.target.value })} /></Field>
                  <Field label="Administrator name" needed><input value={form.owner.name} onChange={(e) => set({ owner: { ...form.owner, name: e.target.value } })} /></Field>
                  <Field label="User ID" needed hint="Used to sign in"><CodeInput maxLength={30} value={form.owner.loginId} onChange={(loginId) => set({ owner: { ...form.owner, loginId } })} suggestion={loginIdFor(form.owner.name, all.data?.flatMap((c) => c.owner?.loginId ?? []) ?? [])} /></Field>
                  <Field label="Password" needed hint={`At least ${PASSWORD_MIN} characters`}>
                    <input type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} value={form.owner.password} onChange={(e) => set({ owner: { ...form.owner, password: e.target.value } })} />
                  </Field>
                </FormGrid>
              </FormSection>
            )}

            {!form.id && (
              <FormSection title="How it starts" description="Copying takes lists, attendance statuses, rules, holidays, number formats and business rules. Never people, sites or pay.">
                <FormGrid cols={3}>
                  <Field label="Start" span={form.start === 'copy' ? undefined : 'full'}>
                    <select value={form.start} onChange={(e) => { const start = e.target.value as Start; set({ start, copyFrom: start === 'copy' && !form.copyFrom ? firstSource() : form.copyFrom }); }}>
                      {START_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </Field>
                  {form.start === 'copy' && (
                    <Field label="Copy from" needed span={2}>
                      <select value={form.copyFrom} onChange={(e) => set({ copyFrom: e.target.value })}>
                        <option value="">Pick a company</option>
                        {all.data?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.isDemo ? ' (demo)' : ''}</option>)}
                      </select>
                    </Field>
                  )}
                </FormGrid>
              </FormSection>
            )}

            <FormSection title="Modules" description="What this company can use. Projects and Sites is always on.">
              <ChoiceGrid options={MODULE_OPTIONS} selected={form.enabledModules} onChange={(v) => set({ enabledModules: v })} />
            </FormSection>

            <FormSection title="Settings" description="Assigned by you; the Super Administrator sees them read-only.">
              <SettingsFields cols={3} keys={PLATFORM_KEYS} values={form.settings} themes={themes.data}
                onChange={(k, v) => set({ settings: { ...form.settings, [k]: v } })} />
            </FormSection>
          </>
        )}
      </FormDialog>

      <FormDialog title="Reset administrator password" subtitle={resetFor ? `${resetFor.name} · ${resetFor.owner?.loginId ?? ''}` : undefined}
        open={!!resetFor} onClose={() => { setResetFor(null); setCodeOff(false); reset.reset(); }} onSubmit={() => reset.mutate()} busy={reset.isPending} error={reset.error} submitLabel="Set password">
        <FormGrid cols={1}>
          <Field label="New password" needed hint={`At least ${PASSWORD_MIN} characters, or the company's own minimum if longer. Also unlocks the account and signs them out everywhere.`}>
            <input type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} value={newPw} onChange={(e) => setNewPw(e.target.value)} />
          </Field>
          <Field label="Also switch off their phone code" hint="Only if they lost their phone and recovery codes"><Toggle checked={codeOff} onChange={setCodeOff} text={codeOff ? 'Yes' : 'No'} /></Field>
        </FormGrid>
      </FormDialog>
    </div>
  );
}
