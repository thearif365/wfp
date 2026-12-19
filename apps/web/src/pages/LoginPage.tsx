import { PASSWORD_MAX } from '@wfp/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { BrandMark, SupportLine } from '@/components/BrandMark';
import { Building } from '@/components/Building';
import { ErrorText, Field } from '@/components/ui';
import { useBrand } from '@/lib/brand';
import { useAuth } from '@/lib/auth';
import { applyRememberedTheme } from '@/lib/theme';

/**
 * Sign-in: User ID + password, beside a picture of a building (hidden on phones). Shown in the last theme used on this device.
 */
export function LoginPage() {
  const { login } = useAuth();
  const brand = useBrand();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(applyRememberedTheme, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await login(loginId, password); } catch (err) { setError(err); setBusy(false); }
  };

  return (
    <div className="login">
      <aside className="login-side" aria-hidden><Building /></aside>
      <form className="login-box" onSubmit={submit}>
        <BrandMark size={22} />
        <h1>{brand.name}</h1>
        {brand.tagline && <p className="muted login-tagline">{brand.tagline}</p>}
        <Field label="User ID"><input autoFocus placeholder="User ID" autoComplete="username" autoCapitalize="none" value={loginId} onChange={(e) => setLoginId(e.target.value)} /></Field>
        <Field label="Password"><input type="password" placeholder="Password" autoComplete="current-password" maxLength={PASSWORD_MAX}
          value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <ErrorText error={error} />
        <button className="btn primary block" disabled={busy || !loginId || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <SupportLine />
      </form>
    </div>
  );
}

