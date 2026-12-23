import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MODULES, PLATFORM_ASSIGNED_SETTINGS, SYSTEM_SETTINGS, settingSections } from '@wfp/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { SettingsFields } from '@/components/SettingsFields';
import { ChoiceGrid, ErrorText, FormSection, OkText, PageHeader } from '@/components/ui';
import { get, put } from '@/lib/api';
import { BRAND_QUERY, useBrand } from '@/lib/brand';
import { Field, FormGrid } from '@/components/ui';
import type { ThemeRow } from '@/lib/theme';

type Value = string | number | boolean;
interface Data { settings: Record<string, Value>; enabledModules: string[] }

/** Platform owner: defaults used for companies that have no value of their own, and for new companies. */
export function PlatformSettingsPage() {
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['platform-settings'], queryFn: () => get<Data>('/api/v1/platform/settings') });
  const themes = useQuery({ queryKey: ['themes'], queryFn: () => get<ThemeRow[]>('/api/v1/themes') });
  const [form, setForm] = useState<Data | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (data.data) setForm(data.data); }, [data.data]);

  const save = useMutation({
    mutationFn: (f: Data) => put<Data>('/api/v1/platform/settings', f),
    onSuccess: () => { setSaved(true); qc.invalidateQueries({ queryKey: ['platform-settings'] }); qc.invalidateQueries({ queryKey: BRAND_QUERY }); },
  });
  const brand = useBrand();
  const [logoError, setLogoError] = useState<unknown>(null);
  const logo = useMutation({
    mutationFn: (v: { which: 'main' | 'group'; logo: string | null }) => put('/api/v1/platform/brand/logo', v),
    onSuccess: () => { setLogoError(null); qc.invalidateQueries({ queryKey: BRAND_QUERY }); },
    onError: setLogoError,
  });
  const pickLogo = (which: 'main' | 'group', file: File | undefined) => {
    if (!file) return;
    if (file.size > 300 * 1024) { setLogoError(new Error('The logo is too big. Pick a picture under 300 KB.')); return; }
    const r = new FileReader();
    r.onload = () => logo.mutate({ which, logo: String(r.result) });
    r.readAsDataURL(file);
  };
  const submit = (e: FormEvent) => { e.preventDefault(); setSaved(false); if (form) save.mutate(form); };

  return (
    <form className="settings-page" onSubmit={submit}>
      <PageHeader title="Platform settings" subtitle="Defaults for new and existing companies, and settings for the whole installation. A company's own setting (on the Companies screen) wins over a default." />
      {form && (
        <>
          {settingSections(PLATFORM_ASSIGNED_SETTINGS).map(({ section, keys }) => (
            <FormSection key={section} title={section} description={section === 'Money, dates and time' ? 'Defaults for companies; each company can be given its own on the Companies screen.' : undefined}>
              <SettingsFields keys={keys} values={form.settings} themes={themes.data} onChange={(k, v) => setForm({ ...form, settings: { ...form.settings, [k]: v } })} />
            </FormSection>
          ))}
          {settingSections(SYSTEM_SETTINGS).map(({ section, keys }) => (
            <FormSection key={section} title={section}
              description={section === 'Branding' ? 'Your name and logo on the sign-in page, the menu, the browser tab and printouts. The logo is saved as soon as you pick it.' : section === 'Demo and new companies' ? 'For every company. Which companies are demo, and how each new one starts, you pick on Companies.' : 'For the whole installation. Backups are listed under Platform → Backups.'}>
              {section === 'Branding' && (
                <FormGrid cols={2}>
                  {([['main', 'Logo', brand.logo, 'PNG, JPG or WebP, under 300 KB. Square works best.'],
                    ['group', 'Group logo', brand.groupLogo, 'Small, after "Part of" at the foot of the sign-in page. Remove it if you do not want it.']] as const).map(([which, label, picture, hint]) => (
                    <Field key={which} label={label} hint={hint}>
                      <div className="logo-pick">
                        {picture ? <img src={picture} alt={label} /> : <span className="muted">No logo</span>}
                        <label className="btn small">
                          {logo.isPending ? 'Saving…' : picture ? 'Change' : 'Pick a picture'}
                          <input type="file" aria-label={`Pick the ${label.toLowerCase()}`} accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { pickLogo(which, e.target.files?.[0]); e.target.value = ''; }} />
                        </label>
                        {picture && <button type="button" className="btn small" aria-label={`Remove the ${label.toLowerCase()}`} disabled={logo.isPending} onClick={() => logo.mutate({ which, logo: null })}>Remove</button>}
                      </div>
                    </Field>
                  ))}
                </FormGrid>
              )}
              <ErrorText error={section === 'Branding' ? logoError : null} />
              <SettingsFields keys={keys} values={form.settings} onChange={(k, v) => setForm({ ...form, settings: { ...form.settings, [k]: v } })} />
            </FormSection>
          ))}
          <FormSection title="Modules for new companies" description="Ticked modules are switched on when you add a company.">
            <ChoiceGrid cols={2} options={MODULES.map((m) => ({ value: m.key, label: m.name, icon: m.icon }))}
              selected={form.enabledModules} onChange={(v) => setForm({ ...form, enabledModules: v })} />
          </FormSection>
        </>
      )}
      <ErrorText error={data.error ?? save.error} />
      {saved && <OkText>Saved.</OkText>}
      <div className="form-actions sticky"><button className="btn primary" disabled={save.isPending || !form}>{save.isPending ? 'Saving…' : 'Save changes'}</button></div>
    </form>
  );
}
