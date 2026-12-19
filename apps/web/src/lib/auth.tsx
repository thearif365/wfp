import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me } from '@wfp/shared';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { PHONE_CODE_EVENT, SIGNED_OUT_EVENT, api, get, getToken, post, setToken } from './api';
import { applyTheme, rememberTheme } from './theme';
import { applySize, applyView } from './view';
import type { ThemeTokens } from '@wfp/shared';

interface AuthState {
  me: Me | undefined;
  loading: boolean;
  signedIn: boolean;
  /** Signs in. True = the password is right and the code from the phone is needed: call again with it. */
  login: (loginId: string, password: string, code?: string) => Promise<boolean>;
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
  const meQuery = useQuery({ queryKey: ['me', token], queryFn: () => get<Me>('/api/v1/auth/me'), enabled: !!token, staleTime: 60_000 });

  // The user's theme follows them to every device.
  useEffect(() => {
    const t = meQuery.data?.theme;
    if (t?.tokens && Object.keys(t.tokens).length) { applyTheme({ key: t.key, name: t.name, tokens: t.tokens as unknown as ThemeTokens }); rememberTheme(t.key); }
  }, [meQuery.data?.theme]);

  // The user's screen size (Normal, Compact or Large) follows them to every device.
  useEffect(() => { if (meQuery.data) applySize(meQuery.data.user.screenSize); }, [meQuery.data?.user.screenSize]); // eslint-disable-line react-hooks/exhaustive-deps

  // The company's view (Classic or Modern, a company setting).
  useEffect(() => { if (meQuery.data) applyView(String(meQuery.data.settings?.viewStyle ?? 'modern')); }, [meQuery.data?.settings?.viewStyle]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onOut = () => { setTok(null); qc.clear(); };
    const onPhoneCode = () => void qc.invalidateQueries({ queryKey: ['me'] });
    window.addEventListener(SIGNED_OUT_EVENT, onOut);
    window.addEventListener(PHONE_CODE_EVENT, onPhoneCode);
    return () => { window.removeEventListener(SIGNED_OUT_EVENT, onOut); window.removeEventListener(PHONE_CODE_EVENT, onPhoneCode); };
  }, [qc]);

  const login = useCallback(async (loginId: string, password: string, code?: string) => {
    const r = await post<{ token?: string; phoneCode?: boolean }>('/api/v1/auth/login', { loginId, password, code });
    if (!r.token) return true;
    setToken(r.token); setTok(r.token);
    return false;
  }, []);

  const logout = useCallback(async () => {
    try { await api('/api/v1/auth/logout', { method: 'POST' }); } catch { /* already signed out */ }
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
