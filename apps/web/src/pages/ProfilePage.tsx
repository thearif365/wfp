import { useMutation, useQuery } from '@tanstack/react-query';
import { PASSWORD_MAX, passwordMin, ROLE_LABELS, SCREEN_SIZES, toScreenSize, type ScreenSize } from '@wfp/shared';
import { useState, type FormEvent } from 'react';
import { NotificationChoices } from '@/components/NotificationChoices';
import { PhoneCodeSection } from '@/components/PhoneCode';
import { ErrorText, Field, FormGrid, FormSection, OkText, PageHeader, Segmented } from '@/components/ui';
import { get, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { applyTheme, rememberTheme, type ThemeRow } from '@/lib/theme';
import { applySize } from '@/lib/view';

/** My profile: theme and screen size (saved to my account), notifications, phone code and password. */
export function ProfilePage() {
  const { me, refresh, replaceToken } = useAuth();
  const themes = useQuery({ queryKey: ['themes'], queryFn: () => get<ThemeRow[]>('/api/v1/themes') });
  const pick = useMutation({
    mutationFn: (t: ThemeRow) => put('/api/v1/auth/me/theme', { themeKey: t.key }),
    onMutate: (t) => { applyTheme(t); rememberTheme(t.key); },
    onSuccess: () => refresh(),
  });
  const resize = useMutation({
    mutationFn: (screenSize: ScreenSize) => put('/api/v1/auth/me/screen-size', { screenSize }),
    onMutate: (s) => applySize(s),
    onSuccess: () => refresh(),
  });

  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const [done, setDone] = useState(false);
  const change = useMutation({
    mutationFn: () => {
      if (pw.next !== pw.again) throw new Error('The two new passwords are not the same.');
      return put<{ token: string }>('/api/v1/auth/me/password', { current: pw.current, next: pw.next });
    },
    onSuccess: (r) => { replaceToken(r.token); setPw({ current: '', next: '', again: '' }); setDone(true); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); setDone(false); change.mutate(); };

  if (!me) return null;
  const size = resize.isPending && resize.variables ? resize.variables : toScreenSize(me.user.screenSize);
  return (
    <div className="settings-page">
      <PageHeader title={me.user.name} subtitle={`${ROLE_LABELS[me.role]} · User ID ${me.user.loginId}`} />

      <FormSection title="Theme" description="Saved to your account and used whenever you sign in.">
        <div className="theme-row">
          {themes.data?.map((t) => (
            <button key={t.key} type="button" className={`theme-card${t.key === me.theme.key ? ' active' : ''}`} onClick={() => pick.mutate(t)}>
              <span className="theme-swatch" style={{ borderColor: t.tokens.border, background: t.tokens.bg }}>
                <span className="side" style={{ background: t.tokens.nav || `color-mix(in srgb, ${t.tokens.accent} 30%, #0c0f0d)` }} />
                <span className="body">
                  <span className="line" style={{ background: t.tokens.text, width: '70%' }} />
                  <span className="line" style={{ background: t.tokens.muted, width: '45%' }} />
                  <span className="line" style={{ background: t.tokens.accent, width: '30%' }} />
                </span>
              </span>
              {t.name}
            </button>
          ))}
        </div>
        <ErrorText error={pick.error} />
      </FormSection>

      <FormSection title="Screen size" description="Saved to your account. Only sizes change; everything else stays the same.">
        <FormGrid cols={2}>
          <Field label="Size" span={2} hint={SCREEN_SIZES.find((s) => s.value === size)?.hint}>
            <Segmented label="Screen size" value={size} options={SCREEN_SIZES.map((s) => ({ value: s.value, label: s.label }))} onChange={(s) => resize.mutate(s)} />
          </Field>
        </FormGrid>
        <ErrorText error={resize.error} />
      </FormSection>

      <NotificationChoices />

      <PhoneCodeSection />

      <FormSection title="Change password" description="Other devices are signed out.">
        <form onSubmit={submit}>
          <FormGrid cols={3}>
            <Field label="Current password" needed><input type="password" autoComplete="current-password" maxLength={PASSWORD_MAX} value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
            <Field label="New password" needed hint={`At least ${passwordMin(me?.settings.passwordMinLength)} characters`}><input type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
            <Field label="New password again" needed><input type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} /></Field>
          </FormGrid>
          <ErrorText error={change.error} />
          {done && <OkText>Password changed. Other devices have been signed out.</OkText>}
          <div className="form-actions"><button className="btn primary" disabled={change.isPending}>Change password</button></div>
        </form>
      </FormSection>
    </div>
  );
}
