import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me } from '@wfp/shared';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { PHONE_CODE_EVENT, SIGNED_OUT_EVENT, api, get, getToken, post, setToken } from './api';
import { askConfirm } from './confirm';
import { forgetPerson, keepMe, keptMe, noConnection, ready, sendWaiting, setOfflineMode, tokenInfo, unsentCount, type OfflineMode } from './offline';
import { deviceLanguage, forgetTyped, setKeepTyping, WORDS } from './register';
import { setUrduAllowed } from './language';
import { applyTheme, rememberTheme } from './theme';
import { applySize, applyView } from './view';
import type { ThemeTokens } from '@wfp/shared';

interface AuthState {
  me: Me | undefined;
  loading: boolean;
  signedIn: boolean;
  /**
   * Signs in. True = the password is right and the code from the phone is needed: call again with it.
   * way "pin": loginId is the mobile number and password the PIN (company rule keeperSignIn).
   */
  login: (loginId: string, password: string, code?: string, way?: 'password' | 'pin') => Promise<boolean>;
  logout: () => Promise<void>;
  /** Swap the token (after a password change). */
  replaceToken: (token: string) => void;
  refresh: () => Promise<unknown>;
}

const AuthContext = createContext<AuthState | null>(null);

/** Keeps the sign-in token and the "me" information; applies the user's theme. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [token, setTok] = useState(getToken());
  // Without a connection the app opens with what it kept of the person (offline.ts); the server checks the sign-in again later.
  const meQuery = useQuery({
    queryKey: ['me', token], enabled: !!token, staleTime: 60_000,
    queryFn: async () => {
      try { const me = await get<Me>('/api/v1/auth/me'); void keepMe(me); return me; } catch (e) {
        const who = tokenInfo(token);
        const kept = noConnection(e) && who ? await keptMe(who.user) : undefined;
        if (!kept) throw e;
        return kept;
      }
    },
  });

  // The user's theme follows them to every device.
  useEffect(() => {
    const t = meQuery.data?.theme;
    if (t?.tokens && Object.keys(t.tokens).length) { applyTheme({ key: t.key, name: t.name, tokens: t.tokens as unknown as ThemeTokens }); rememberTheme(t.key); }
  }, [meQuery.data?.theme]);

  // The user's screen size (Normal, Compact or Large) follows them to every device.
  useEffect(() => { if (meQuery.data) applySize(meQuery.data.user.screenSize); }, [meQuery.data?.user.screenSize]); // eslint-disable-line react-hooks/exhaustive-deps

  // The company's view (Classic or Modern, a company setting).
  // Business rule urduScreens: a company that keeps every screen in English hides the language pickers.
  const urdu = !meQuery.data || meQuery.data.settings?.urduScreens !== 'english';
  useEffect(() => { setUrduAllowed(urdu); }, [urdu]);
  // Business rule offlineMode: what the phone keeps when there is no internet.
  const offline = String(meQuery.data?.settings?.offlineMode ?? 'full') as OfflineMode;
  if (meQuery.data) setOfflineMode(offline); // before the pages below read the phone's copy
  useEffect(() => { if (meQuery.data) setKeepTyping(offline === 'typing'); }, [offline, !!meQuery.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (meQuery.data) applyView(String(meQuery.data.settings?.viewStyle ?? 'modern')); }, [meQuery.data?.settings?.viewStyle]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Signed out by the server (the sign-in ended, or was ended): the phone keeps only the marks that wait, as at sign-out.
    const onOut = () => { const who = tokenInfo(token); if (who) { void forgetPerson(who.user); forgetTyped(who.user); } setTok(null); qc.clear(); };
    const onPhoneCode = () => void qc.invalidateQueries({ queryKey: ['me'] });
    window.addEventListener(SIGNED_OUT_EVENT, onOut);
    window.addEventListener(PHONE_CODE_EVENT, onPhoneCode);
    return () => { window.removeEventListener(SIGNED_OUT_EVENT, onOut); window.removeEventListener(PHONE_CODE_EVENT, onPhoneCode); };
  }, [qc, token]);

  const login = useCallback(async (loginId: string, password: string, code?: string, way: 'password' | 'pin' = 'password') => {
    const body = way === 'pin' ? { mobile: loginId, pin: password, code } : { loginId, password, code };
    const r = await post<{ token?: string; phoneCode?: boolean }>('/api/v1/auth/login', body);
    if (!r.token) return true;
    setToken(r.token); setTok(r.token);
    return false;
  }, []);

  const logout = useCallback(async () => {
    const who = tokenInfo(getToken());
    // Marks that wait on the phone: send them first; whatever is left stays, if the person agrees.
    if (who) {
      await ready();
      if (unsentCount(who.user) && navigator.onLine) await sendWaiting(who.user).catch(() => 0);
      const left = unsentCount(who.user), lang = deviceLanguage(), w = WORDS[lang];
      const text = <span dir={lang === 'ur' ? 'rtl' : undefined} lang={lang} style={{ display: 'block' }}>{w.signOutAsk(left)}</span>;
      if (left && !(await askConfirm({ text, ok: w.signOutYes, cancel: w.stay }))) return;
    }
    try { await api('/api/v1/auth/logout', { method: 'POST' }); } catch { /* already signed out */ }
    if (who) { await forgetPerson(who.user); forgetTyped(who.user); }
    setToken(null); setTok(null); qc.clear();
  }, [qc]);

  const replaceToken = useCallback((t: string) => { setToken(t); setTok(t); }, []);

  return (
    <AuthContext.Provider value={{
      me: meQuery.data, loading: !!token && meQuery.isLoading, signedIn: !!token && !!meQuery.data,
      login, logout, replaceToken, refresh: () => meQuery.refetch(),
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
}
