import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { getToken, setToken } from '@/lib/api';
import { AuthProvider } from '@/lib/auth';

const CODES = ['AAAA-BBBB-CCC2', 'AAAA-BBBB-CCC3'];
let on = false; let required = true;
let answers: Record<string, () => { status?: number; body: unknown }>;
const calls: { path: string; body: Record<string, unknown> }[] = [];
const me = () => ({
  user: { id: 'u1', loginId: 'ali', name: 'Ali', screenSize: 'normal' }, role: 'user', company: { id: 'c1', code: 'C', name: 'Demo Co' },
  sites: [], enabledModules: [], settings: {}, favorites: [], theme: { key: 'x', name: 'x', tokens: {} }, phoneCode: { on, required, recoveryLeft: on ? 8 : 0 },
});

beforeEach(() => {
  on = false; required = true; calls.length = 0;
  answers = {
    '/api/v1/auth/me': () => ({ body: { data: me() } }),
    '/api/v1/auth/me/phone-code/start': () => ({ body: { data: { key: 'ABCDEFGH', link: 'otpauth://totp/X:ali?secret=ABCDEFGH' } } }),
    '/api/v1/auth/me/phone-code/confirm': () => { on = true; return { body: { data: { recoveryCodes: CODES, token: 'new-token' } } }; },
  };
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit = {}) => {
    if (init.body) calls.push({ path, body: JSON.parse(init.body as string) });
    const a = answers[path]?.() ?? { body: { data: [] } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200 });
  }));
});
afterEach(() => { cleanup(); setToken(null); vi.unstubAllGlobals(); });

const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><AuthProvider><App /></AuthProvider></MemoryRouter>
  </QueryClientProvider>,
);

describe('phone code', () => {
  it('when the company requires it: set up, see the recovery codes, then go on', async () => {
    setToken('old-token');
    open();
    await screen.findByRole('heading', { name: 'Set up your phone code' });
    fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set up the phone code' }));
    await screen.findByRole('img', { name: /QR code/ });
    expect(screen.getByText('ABCD EFGH')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Code from your phone'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Switch on' }));
    await screen.findByText(CODES[0]!);
    expect(getToken()).toBe('new-token'); // kept at once: the old sign-in has ended
    fireEvent.click(screen.getByRole('button', { name: 'I have saved them' }));
    await waitFor(() => expect(screen.queryByText(CODES[0]!)).toBeNull());
    expect(screen.queryByRole('heading', { name: 'Set up your phone code' })).toBeNull();
  });

  it('sign-in asks for the code, also as a recovery code', async () => {
    required = false; on = true;
    answers['/api/v1/auth/login'] = () => {
      const { code } = calls.at(-1)!.body;
      return !code ? { body: { data: { phoneCode: true } } } : code === '123456' ? { body: { data: { token: 't' } } } : { status: 401, body: { error: { code: 'wrong_code', message: 'That code is wrong.' } } };
    };
    open();
    fireEvent.change(screen.getByPlaceholderText('User ID'), { target: { value: 'ali' } });
    fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const box = await screen.findByLabelText('Code from your phone');
    expect(box).toHaveAttribute('autocomplete', 'one-time-code');
    fireEvent.click(screen.getByRole('button', { name: 'I do not have my phone' }));
    fireEvent.change(screen.getByLabelText('Recovery code'), { target: { value: 'XXXX' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByText('That code is wrong.');
    fireEvent.click(screen.getByRole('button', { name: 'Use my phone' }));
    fireEvent.change(screen.getByLabelText('Code from your phone'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(getToken()).toBe('t'));
    expect(calls.at(-1)!.body).toEqual({ loginId: 'ali', password: 'pw', code: '123456' });
  });
});
