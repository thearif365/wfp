import { PASSWORD_MAX } from '@wfp/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { BrandMark, SupportLine } from '@/components/BrandMark';
import { Building } from '@/components/Building';
import { CodeBox } from '@/components/PhoneCode';
import { ErrorText, Field, Segmented } from '@/components/ui';
import { useBrand } from '@/lib/brand';
import { useAuth } from '@/lib/auth';
import { ready, waitingPeople } from '@/lib/offline';
import { WORDS } from '@/lib/register';
import { Speaks, useLanguage, type Language } from '@/lib/language';
import { LOGIN_WORDS } from '@/lib/words';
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
  const [lang, setLang] = useLanguage(), w = LOGIN_WORDS[lang];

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
        <Speaks lang={lang} className="login-words">
        <div className="login-top">
          <BrandMark size={22} />
          <Segmented<Language> label="Language / زبان" value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'ur', label: 'اردو' }]} />
        </div>
        <h1>{brand.name}</h1>
        {step === 'password' ? (
          <>
            {brand.tagline && <p className="muted login-tagline">{brand.tagline}</p>}
            <Field label={w.userId}><input autoFocus placeholder={w.userId} dir="ltr" autoComplete="username" autoCapitalize="none" value={loginId} onChange={(e) => setLoginId(e.target.value)} /></Field>
            <Field label={w.password}><input type="password" placeholder={w.password} dir="ltr" autoComplete="current-password" maxLength={PASSWORD_MAX}
              value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          </>
        ) : (
          <>
            <p className="muted login-tagline">{step === 'phone' ? w.phoneHelp : w.recoveryHelp}</p>
            <Field label={step === 'phone' ? w.phoneCode : w.recoveryCode}><div dir="ltr"><CodeBox key={step} autoFocus recovery={step === 'recovery'} value={code} onChange={setCode} /></div></Field>
          </>
        )}
        {waits.length > 0 && <p className="alert warn login-waits" role="status">{WORDS[lang].loginWaits(waits.join(lang === 'ur' ? '، ' : ', '))}</p>}
        <div lang="en" dir="ltr"><ErrorText error={error} /></div>
        <button className="btn primary block" disabled={busy || !loginId || !password || (step !== 'password' && !code.trim())}>{busy ? w.signingIn : w.signIn}</button>
        {step !== 'password' && (
          <div className="login-other">
            <button type="button" className="link" onClick={() => { go('password'); setPassword(''); }}>{w.back}</button>
            <button type="button" className="link" onClick={() => go(step === 'phone' ? 'recovery' : 'phone')}>{step === 'phone' ? w.noPhone : w.usePhone}</button>
          </div>
        )}
        <SupportLine />
        {brand.groupLogo && <p className="login-group"><span>{w.partOf}</span><img src={brand.groupLogo} alt="Group logo" /></p>}
        </Speaks>
      </form>
    </div>
  );
}
