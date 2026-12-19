import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { isBusinessRule } from '@wfp/shared';
import { SettingsFields } from '@/components/SettingsFields';
import { ErrorText, Field, FormGrid, FormSection, OkText, PageHeader } from '@/components/ui';
import { get, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type Value = string | number | boolean;
interface Data {
  company: { name: string; code: string; address: string | null; phone: string | null; email: string | null };
  settings: Record<string, Value>; readOnly: string[]; editable: string[];
}

/** Super Administrator: company profile and company settings. Platform-assigned settings are shown read-only. */
export function CompanyPage() {
  const qc = useQueryClient();
  const { refresh } = useAuth();
  const data = useQuery({ queryKey: ['company'], queryFn: () => get<Data>('/api/v1/company') });
  const [form, setForm] = useState<{ name: string; address: string; phone: string; email: string; settings: Record<string, Value> } | null>(null);
  const [saved, setSaved] = useState(false);
  // Settings home links to #rules: scroll there once the form is on screen.
  useEffect(() => { if (form && window.location.hash === '#rules') document.getElementById('rules')?.scrollIntoView(); }, [!!form]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const d = data.data;
    if (d) setForm({ name: d.company.name, address: d.company.address ?? '', phone: d.company.phone ?? '', email: d.company.email ?? '', settings: d.settings });
  }, [data.data]);

  const save = useMutation({
    mutationFn: () => put('/api/v1/company', { ...form, settings: Object.fromEntries(data.data!.editable.map((k) => [k, form!.settings[k]])) }),
    onSuccess: () => { setSaved(true); qc.invalidateQueries({ queryKey: ['company'] }); refresh(); },
  });
  const setValue = (k: string, v: Value) => form && setForm({ ...form, settings: { ...form.settings, [k]: v } });
  const submit = (e: FormEvent) => { e.preventDefault(); setSaved(false); save.mutate(); };

  if (!form || !data.data) return <div className="settings-page"><ErrorText error={data.error} /></div>;
  return (
    <form className="settings-page" onSubmit={submit}>
      <PageHeader title="Company" subtitle={`Code ${data.data.company.code}`} />
      <FormSection title="Profile" description="Printed on reports, registers and payslips.">
        <FormGrid cols={2}>
          <Field label="Company name" needed span="full"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Phone"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="Email"><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="Address" span="full"><input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
        </FormGrid>
      </FormSection>
      <FormSection title="Settings" description="Sign-in, look and numbering for your company.">
        <SettingsFields keys={data.data.editable.filter((k) => !isBusinessRule(k))} values={form.settings} onChange={setValue} />
      </FormSection>
      <div id="rules" />
      {data.data.editable.some(isBusinessRule) && <FormSection title="Business rules" description="How the business works. Change any time: new entries follow the new rule, saved entries stay as they are.">
        <SettingsFields keys={data.data.editable.filter(isBusinessRule)} values={form.settings} onChange={setValue} />
      </FormSection>}
      <FormSection title="Set by the platform owner" description="Ask the platform owner to change these.">
        <SettingsFields keys={data.data.readOnly} values={form.settings} readOnly={data.data.readOnly} onChange={() => undefined} />
      </FormSection>
      <ErrorText error={save.error} />
      {saved && <OkText>Saved.</OkText>}
      <div className="form-actions sticky"><button className="btn primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save changes'}</button></div>
    </form>
  );
}
