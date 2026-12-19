import { useMutation } from '@tanstack/react-query';
import { PASSWORD_MAX } from '@wfp/shared';
import { useMemo, useState, type FormEvent } from 'react';
import { encode } from 'uqr';
import { BrandMark, SupportLine } from '@/components/BrandMark';
import { Badge, ErrorText, Field, FormGrid, FormSection, OkText } from '@/components/ui';
import { post, setToken } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBrand } from '@/lib/brand';
import { saveBlob } from '@/lib/share';

/** The QR code, drawn here: the key inside never leaves this screen. Always black on white, so every phone can read it. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => {
    const q = encode(text, { border: 4 });
    return { size: q.size, path: q.data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('') };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" /><path d={path} fill="#000" />
    </svg>
  );
}

/** Where a code is typed: the phone offers its number keys; recovery codes have letters, so they get the normal ones. */
export function CodeBox({ value, onChange, recovery = false, autoFocus = false }: { value: string; onChange: (v: string) => void; recovery?: boolean; autoFocus?: boolean }) {
  return recovery
    ? <input key="recovery" className="code" autoFocus={autoFocus} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={20} placeholder="XXXX-XXXX-XXXX" value={value} onChange={(e) => onChange(e.target.value)} />
    : <input key="phone" className="code" autoFocus={autoFocus} autoComplete="one-time-code" inputMode="numeric" maxLength={7} placeholder="000000" value={value} onChange={(e) => onChange(e.target.value)} />;
}

/** Recovery codes, shown once. */
function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const brand = useBrand();
  const { me } = useAuth();
  const [copied, setCopied] = useState(false);
  const text = `${brand.name}: recovery codes for ${me?.user.loginId ?? ''}\r\nEach code signs you in once, without your phone.\r\n\r\n${codes.join('\r\n')}\r\n`;
  return (
    <div className="phone-code">
      <p><strong>Keep these recovery codes somewhere safe, not only on your phone.</strong> Each one signs you in once if the phone is lost. They are not shown again.</p>
      <ul className="recovery-codes code">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="form-actions">
        <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => undefined)}>{copied ? 'Copied' : 'Copy'}</button>
        <button type="button" className="btn" onClick={() => saveBlob(new Blob([text], { type: 'text/plain' }), 'recovery-codes.txt')}>Save as file</button>
        <button type="button" className="btn primary" onClick={onDone}>I have saved them</button>
      </div>
    </div>
  );
}

/** Switching on: password, QR code, a code from the phone, recovery codes. `onCodes` tells that the code is on and the last step is showing. */
export function PhoneCodeSetup({ onDone, onCodes }: { onDone: () => void; onCodes?: () => void }) {
  const { me } = useAuth();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const start = useMutation({ mutationFn: () => post<{ key: string; link: string }>('/api/v1/auth/me/phone-code/start', { password }), onSuccess: () => setPassword('') });
  const confirm = useMutation({
    mutationFn: () => post<{ recoveryCodes: string[]; token: string }>('/api/v1/auth/me/phone-code/confirm', { code }),
    // The old sign-in has just ended: keep the new one at once, so a reload here does not sign the person out.
    onSuccess: (r) => { setToken(r.token); onCodes?.(); },
  });
  if (confirm.data) return <RecoveryCodes codes={confirm.data.recoveryCodes} onDone={onDone} />;
  if (!start.data) {
    return (
      <form className="phone-code" onSubmit={(e: FormEvent) => { e.preventDefault(); start.mutate(); }}>
        <p>You need an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator. It works without internet.</p>
        <input type="hidden" autoComplete="username" value={me?.user.loginId ?? ''} readOnly />
        <FormGrid cols={2}>
          <Field label="Your password"><input type="password" autoComplete="current-password" maxLength={PASSWORD_MAX} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        </FormGrid>
        <ErrorText error={start.error} />
        <div className="form-actions"><button className="btn primary" disabled={!password || start.isPending}>Set up the phone code</button></div>
      </form>
    );
  }
  return (
    <form className="phone-code" onSubmit={(e: FormEvent) => { e.preventDefault(); confirm.mutate(); }}>
      <div className="phone-code-scan">
        <QrCode text={start.data.link} label="QR code for the authenticator app" />
        <div>
          <p><strong>1.</strong> In the authenticator app, choose to add an account and scan this picture.</p>
          <p className="muted small">Cannot scan? Type this key in the app: <span className="code qr-key">{start.data.key.match(/.{1,4}/g)!.join(' ')}</span></p>
          <p><strong>2.</strong> Type the six digits the app shows.</p>
          <Field label="Code from your phone"><CodeBox autoFocus value={code} onChange={setCode} /></Field>
        </div>
      </div>
      <ErrorText error={confirm.error} />
      <div className="form-actions"><button className="btn primary" disabled={!code.trim() || confirm.isPending}>Switch on</button></div>
    </form>
  );
}

/** Code on: new recovery codes, or switch it off (also the way to change phones). Both ask for the password and a code. */
function PhoneCodeManage({ onDone }: { onDone: (said: string) => void }) {
  const { me } = useAuth();
  const [want, setWant] = useState<'off' | 'recovery' | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const run = useMutation({
    mutationFn: () => post<{ recoveryCodes?: string[] }>(`/api/v1/auth/me/phone-code/${want!}`, { password, code }),
    onSuccess: () => { if (want === 'off') onDone('Phone code switched off.'); },
  });
  const pick = (w: typeof want) => { setWant(w); setPassword(''); setCode(''); run.reset(); };
  const left = me?.phoneCode?.recoveryLeft ?? 0;
  if (run.data?.recoveryCodes) return <RecoveryCodes codes={run.data.recoveryCodes} onDone={() => onDone('New recovery codes saved.')} />;
  if (!want) {
    return (
      <div className="phone-code">
        <p><Badge tone="ok">On</Badge> After your password you type the code your phone shows. {left} recovery {left === 1 ? 'code' : 'codes'} left.</p>
        {left < 3 && <p><Badge tone="warn">Few recovery codes left</Badge> Make new ones before they run out.</p>}
        <div className="form-actions">
          <button type="button" className="btn" onClick={() => pick('recovery')}>New recovery codes</button>
          <button type="button" className="btn" onClick={() => pick('off')}>{me?.phoneCode?.required ? 'Change phone' : 'Switch off or change phone'}</button>
        </div>
      </div>
    );
  }
  return (
    <form className="phone-code" onSubmit={(e) => { e.preventDefault(); run.mutate(); }}>
      <p>{want === 'recovery' ? 'You get eight new codes. The old ones stop working.'
        : me?.phoneCode?.required ? 'The code is switched off on the old phone, then you set it up on the new one straight away.'
          : 'You sign in with your password only. To use another phone, switch it on again from that phone.'}</p>
      <FormGrid cols={2}>
        <Field label="Your password"><input type="password" autoFocus autoComplete="current-password" maxLength={PASSWORD_MAX} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Field label="Code" hint="From your phone, or a recovery code"><input className="code" autoComplete="one-time-code" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
      </FormGrid>
      <ErrorText error={run.error} />
      <div className="form-actions">
        <button type="button" className="btn" onClick={() => pick(null)}>Cancel</button>
        <button className="btn primary" disabled={!password || !code.trim() || run.isPending}>{want === 'recovery' ? 'Make new codes' : 'Switch off'}</button>
      </div>
    </form>
  );
}

/** My profile: the phone code at sign-in. */
export function PhoneCodeSection() {
  const { me, refresh } = useAuth();
  const [setup, setSetup] = useState(false);
  const [said, setSaid] = useState('');
  const [round, setRound] = useState(0); // a finished change starts the section afresh
  const finish = (text: string) => { void refresh().then(() => { setSetup(false); setSaid(text); setRound((n) => n + 1); }); };
  return (
    <FormSection title="Phone code at sign-in" description="A second step after your password, so a stolen password alone is not enough.">
      {setup ? <PhoneCodeSetup onDone={() => finish('Phone code is on. Other devices have been signed out.')} />
        : me?.phoneCode?.on ? <PhoneCodeManage key={round} onDone={finish} />
          : (
            <div className="phone-code">
              <p><Badge>Off</Badge> You sign in with your password only.</p>
              <div className="form-actions"><button type="button" className="btn primary" onClick={() => { setSaid(''); setSetup(true); }}>Switch on</button></div>
            </div>
          )}
      {said && !setup && <OkText>{said}</OkText>}
    </FormSection>
  );
}

/** The whole screen when the company asks for a phone code and this person has none yet. */
export function PhoneCodeRequired({ onCodes, onDone }: { onCodes: () => void; onDone: () => void }) {
  const { me, logout } = useAuth();
  return (
    <div className="setup-page">
      <div className="setup-box">
        <BrandMark size={22} />
        <h1>Set up your phone code</h1>
        <p className="muted">{me?.company?.name ?? 'Your company'} asks for a code from your phone at sign-in. You do this once.</p>
        <PhoneCodeSetup onCodes={onCodes} onDone={onDone} />
        <button type="button" className="btn ghost" onClick={() => void logout()}>Sign out</button>
        <SupportLine />
      </div>
    </div>
  );
}
