import { PASSWORD_MAX } from '@wfp/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { BrandMark, SupportLine } from '@/components/BrandMark';
import { Building } from '@/components/Building';
import { CodeBox } from '@/components/PhoneCode';
import { ErrorText, Field } from '@/components/ui';
import { useBrand } from '@/lib/brand';
import { useAuth } from '@/lib/auth';
import { ready, waitingPeople } from '@/lib/offline';
import { deviceLanguage, WORDS } from '@/lib/register';
import { applyRememberedTheme } from '@/lib/theme';

/**
 * Sign-in: User ID + password, then the code from the phone for people who use one, beside a picture of a building
 * (hidden on phones). Shown in the last theme used on this device.
 */
export function LoginPage() {
  const { login } = useAuth();
  const brand = useBrand();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<'password' | 'phone' | 'recovery'>('password');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(applyRememberedTheme, []);
  // Marks made without internet that wait for somebody to sign in and send them.
  const [waits, setWaits] = useState<string[]>([]);
  useEffect(() => { void ready().then(() => setWaits(waitingPeople().map((p) => p.name || 'someone'))); }, []);
  const lang = deviceLanguage();

  const go = (s: typeof step) => { setStep(s); setCode(''); setError(null); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      if (await login(loginId, password, step === 'password' ? undefined : code)) { go('phone'); setBusy(false); }
    } catch (err) { setError(err); setCode(''); setBusy(false); }
  };

  return (
    <div className="login">
      <aside className="login-side" aria-hidden><Building /></aside>
      <form className="login-box" onSubmit={submit}>
        <BrandMark size={22} />
        <h1>{brand.name}</h1>
        {step === 'password' ? (
          <>
            {brand.tagline && <p className="muted login-tagline">{brand.tagline}</p>}
            <Field label="User ID"><input autoFocus placeholder="User ID" autoComplete="username" autoCapitalize="none" value={loginId} onChange={(e) => setLoginId(e.target.value)} /></Field>
            <Field label="Password"><input type="password" placeholder="Password" autoComplete="current-password" maxLength={PASSWORD_MAX}
              value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          </>
        ) : (
          <>
            <p className="muted login-tagline">{step === 'phone' ? 'Open the authenticator app on your phone and type the six digits it shows.' : 'Type one of the recovery codes you saved. Each works once.'}</p>
            <Field label={step === 'phone' ? 'Code from your phone' : 'Recovery code'}><CodeBox key={step} autoFocus recovery={step === 'recovery'} value={code} onChange={setCode} /></Field>
          </>
        )}
        {waits.length > 0 && <p className="alert warn login-waits" role="status" dir={lang === 'ur' ? 'rtl' : undefined} lang={lang}>{WORDS[lang].loginWaits(waits.join(', '))}</p>}
        <ErrorText error={error} />
        <button className="btn primary block" disabled={busy || !loginId || !password || (step !== 'password' && !code.trim())}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {step !== 'password' && (
          <div className="login-other">
            <button type="button" className="link" onClick={() => { go('password'); setPassword(''); }}>Back</button>
            <button type="button" className="link" onClick={() => go(step === 'phone' ? 'recovery' : 'phone')}>{step === 'phone' ? 'I do not have my phone' : 'Use my phone'}</button>
          </div>
        )}
        <SupportLine />
        {brand.groupLogo && <p className="login-group"><span>Part of</span><img src={brand.groupLogo} alt="Group logo" /></p>}
      </form>
    </div>
  );
}
