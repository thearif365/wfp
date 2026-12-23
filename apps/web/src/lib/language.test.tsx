import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import type { Me } from '@wfp/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { Pager, TableState } from '@/components/ui';
import { markWords, monthName, pendingWords, weekdayOf } from './attendance';
import { deviceLanguage, setDeviceLanguage, Speaks, useLanguage } from './language';
import { buildNav, navIn } from './nav';
import { WORDS } from './register-words';
import { HOME_WORDS, LIST_WORDS, LOGIN_WORDS, NOTE_WORDS, SHELL_WORDS, UI_WORDS } from './words';

afterEach(() => { cleanup(); setDeviceLanguage('en'); });

describe('one language for the whole phone', () => {
  it('picked on one screen, every screen follows, and the phone keeps it', () => {
    const a = renderHook(() => useLanguage()), b = renderHook(() => useLanguage());
    act(() => a.result.current[1]('ur'));
    expect(b.result.current[0]).toBe('ur');
    expect(deviceLanguage()).toBe('ur');
    expect(localStorage.getItem('wfp.register.language')).toBe('ur');
  });

  it('shared parts speak the language of their screen, right to left in Urdu; elsewhere English', () => {
    render(<>
      <Speaks lang="ur"><Pager total={30} one="شیٹ" many="شیٹیں" page={1} pages={3} onPage={() => undefined} /><TableState loading /></Speaks>
      <Pager total={30} one="sheet" many="sheets" page={1} pages={3} onPage={() => undefined} />
    </>);
    expect(screen.getByText('اگلا صفحہ').closest('[dir="rtl"]')).toHaveAttribute('lang', 'ur');
    expect(screen.getByText(/30 شیٹیں · صفحہ 1 \(کل 3\)/)).toBeInTheDocument();
    expect(screen.getByText('کھل رہا ہے…')).toBeInTheDocument();
    expect(screen.getByText('Next').closest('[dir="rtl"]')).toBeNull();
    expect(screen.getByText('30 sheets · page 1 of 3')).toBeInTheDocument();
  });
});

describe('Urdu words', () => {
  const me: Me = {
    role: 'user', enabledModules: ['employees', 'attendance', 'payroll'], sites: [{ id: 'b', code: 'B', name: 'B', permissions: ['attendance.view', 'attendance.add', 'employees.view'] }],
    user: { id: 'u', loginId: 'k', name: 'Keeper', role: 'user', themeKey: null, screenSize: 'normal', favorites: [], createMenu: [] },
    company: { id: 'c', code: 'C', name: 'C', isDemo: false }, settings: {}, theme: { key: 'light', name: 'Light', tokens: {} },
  };

  it('the timekeeper\'s menu is all in Urdu; English stays as it was', () => {
    const nav = buildNav(me), ur = navIn('ur', nav);
    expect(ur.home.label).toBe('ہوم');
    expect(ur.groups.map((g) => g.label)).toEqual(['افرادی قوت', 'حاضری اور چھٹی']);
    expect(ur.groups.flatMap((g) => g.items.map((i) => i.label)).filter((l) => /[A-Za-z]/.test(l))).toEqual([]);
    expect(navIn('en', nav)).toBe(nav);
  });

  it('every sentence has its Urdu, and no Urdu is left in English', () => {
    const check = (en: unknown, ur: unknown, path: string) => {
      if (en && typeof en === 'object') { for (const k of Object.keys(en)) check((en as Record<string, unknown>)[k], (ur as Record<string, unknown>)?.[k], `${path}.${k}`); return; }
      const said = (x: unknown) => {
        if (typeof x !== 'function') return String(x ?? '');
        const f = x as (...a: unknown[]) => unknown;
        try { return String(f(...Array.from({ length: Math.max(f.length, 1) }, () => '7'))); } catch { return String(f({ standard: 8, overtime: 4 })); }
      };
      if (!said(en)) return;
      expect(said(ur), path).toMatch(/[\u0600-\u06FF]/);
    };
    for (const [name, w] of Object.entries({ UI_WORDS, SHELL_WORDS, HOME_WORDS, LOGIN_WORDS, LIST_WORDS, NOTE_WORDS, WORDS })) {
      check(w.en, w.ur, name);
    }
  });

  it('marks, days and months in Urdu use the company\'s Urdu name of a status, or its English one', () => {
    const half = { code: 'HD', name: 'Half day', nameUr: 'آدھا دن', hours: 4, overtime: 1, remarks: null };
    expect(markWords(half, 'ur')).toBe('آدھا دن، 4 گھنٹے، اوور ٹائم 1 گھنٹے');
    expect(markWords({ ...half, nameUr: null }, 'ur')).toBe('Half day، 4 گھنٹے، اوور ٹائم 1 گھنٹے');
    expect(markWords(half)).toBe('Half day, 4 h, overtime 1 h');
    expect(markWords(null, 'ur')).toBe('حاضری نہیں لگی');
    expect(monthName('2026-12', 'ur')).toBe('دسمبر 2026');
    expect(weekdayOf('2026-12-25', 'ur')).toBe('جمعہ');
    expect(pendingWords({ state: 'draft', people: 12, marked: 9 }, 'ur')).toBe('نامکمل، 12 میں سے 9 کی حاضری لگی');
  });
});
