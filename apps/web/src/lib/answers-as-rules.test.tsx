import { cleanup, render, screen } from '@testing-library/react';
import { MODULE_KEYS, rolePermissions, SETTINGS, type Me } from '@wfp/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { say, slipRule } from '@/pages/payroll/PayrollPrintPage';
import { demoShown } from './demo';
import { deviceLanguage, setDeviceLanguage, setUrduAllowed } from './language';
import { buildNav, dashboardOf } from './nav';
import { forgetTyped, keepUnsaved, readUnsaved, setKeepTyping } from './register';

// The answers given while the program was built, as business rules: each option works, the answer is where it starts.
const person = (role: Me['role'], permissions: string[], settings: Me['settings'] = {}): Me => ({
  role, enabledModules: MODULE_KEYS, sites: [{ id: 's', code: 'S', name: 'S', permissions }], settings,
  user: { id: 'u', loginId: 'u', name: 'U', role, themeKey: null, screenSize: 'normal', favorites: [], createMenu: [] },
  company: { id: 'c', code: 'C', name: 'C', isDemo: false }, theme: { key: 'light', name: 'Light', tokens: {} },
});

afterEach(() => { cleanup(); setUrduAllowed(true); setDeviceLanguage('en'); setKeepTyping(false); });

describe('answers as business rules', () => {
  it('start where the answers were', () => {
    const start = Object.fromEntries(SETTINGS.map((s) => [s.key, s.default]));
    expect(start).toMatchObject({ notifyOptOut: 'yes', offlineMode: 'full', urduScreens: 'keepers', wageSlipLanguage: 'both', payslipLanguage: 'both', payMarking: 'person', dashboardPlace: 'home' });
    for (const key of ['notifyOptOut', 'offlineMode', 'urduScreens', 'wageSlipLanguage', 'payslipLanguage', 'payMarking', 'dashboardPlace']) {
      const s = SETTINGS.find((x) => x.key === key)!;
      expect([s.scope, s.group, s.options!.some((o) => o.value === s.default)]).toEqual(['company', 'rules', true]);
    }
  });

  it('demo mark and new company start: platform settings, starting at "mark and fence" and "empty with Getting ready"', () => {
    for (const [key, start] of [['demoMark', 'fence'], ['newCompanyStart', 'checklist']]) {
      const s = SETTINGS.find((x) => x.key === key)!;
      expect([s.scope, s.default, s.options!.length]).toEqual(['system', start, 3]);
    }
    const demo = (demoMark?: string): Me => ({ ...person('company_owner', []), company: { id: 'c', code: 'C', name: 'C', isDemo: true }, settings: demoMark ? { demoMark } : {} });
    expect([demoShown(demo()), demoShown(demo('fence')), demoShown(demo('strip')), demoShown(demo('none'))]).toEqual([true, true, true, false]);
    expect(demoShown(person('company_owner', []))).toBe(false);
    expect(demoShown(null)).toBe(false);
  });

  it('slips: both languages, English only, or Urdu only when picked at printing', () => {
    expect(slipRule({}, 'labor')).toBe('both');
    expect(slipRule({ wageSlipLanguage: 'en', payslipLanguage: 'choose' }, 'labor')).toBe('en');
    expect(slipRule({ wageSlipLanguage: 'en', payslipLanguage: 'choose' }, 'staff')).toBe('choose');
    const words = ['Net to pay', 'خالص ادائیگی'] as const;
    render(<div data-testid="both">{say(words, 'both')}</div>);
    expect(screen.getByTestId('both').textContent).toBe('Net to pay خالص ادائیگی');
    expect(screen.getByText('خالص ادائیگی').getAttribute('dir')).toBe('rtl');
    expect(say(words, 'en')).toBe('Net to pay');
    expect(say(words, 'ur')).toBe('خالص ادائیگی');
  });

  it('a company that keeps every screen in English: the phone shows English, and keeps its own pick for later', () => {
    setDeviceLanguage('ur');
    setUrduAllowed(false);
    expect(deviceLanguage()).toBe('en');
    expect(localStorage.getItem('wfp.register.language')).toBe('ur');
    setUrduAllowed(true);
    expect(deviceLanguage()).toBe('ur');
  });

  it('dashboards on Home, or on their own page in the menu', () => {
    const hr = person('user', rolePermissions('hr-manager', MODULE_KEYS));
    const boss = person('user', ['reports.view', 'payroll.view']);
    const keeper = person('user', rolePermissions('timekeeper', MODULE_KEYS));
    expect([dashboardOf(hr), dashboardOf(boss), dashboardOf(keeper)]).toEqual(['hr', 'boss', null]);
    const links = (me: Me) => buildNav(me).groups.flatMap((g) => g.items.map((i) => i.to));
    expect(links(hr)).not.toContain('/dashboard');
    expect(links({ ...hr, settings: { dashboardPlace: 'page' } })).toContain('/dashboard');
    expect(buildNav({ ...boss, settings: { dashboardPlace: 'page' } }).groups.find((g) => g.key === 'reports')?.items[0]?.to).toBe('/dashboard');
    expect(links({ ...keeper, settings: { dashboardPlace: 'page' } })).not.toContain('/dashboard');
  });

  it('offlineMode = typing keeps typed marks on the phone; signing out forgets them', () => {
    const here = { user: 'k', siteId: 's', date: '2026-12-23', category: 'labor' };
    setKeepTyping(true);
    keepUnsaved({ ...here, version: 1, marks: { p: { statusId: 'x', hours: '8', overtime: '', remarks: '' } } });
    expect(JSON.parse(localStorage.getItem('wfp.register.typed')!)).toHaveLength(1);
    forgetTyped('k');
    expect(readUnsaved(here)).toBeUndefined();
    expect(JSON.parse(localStorage.getItem('wfp.register.typed')!)).toEqual([]);
    // Brought back when the program opens again.
    localStorage.setItem('wfp.register.typed', JSON.stringify([{ ...here, version: 2, marks: {} }]));
    setKeepTyping(false);
    expect(localStorage.getItem('wfp.register.typed')).toBeNull(); // switched off: the phone's copy goes
    localStorage.setItem('wfp.register.typed', JSON.stringify([{ ...here, version: 2, marks: {} }]));
    setKeepTyping(true);
    expect(readUnsaved(here)?.version).toBe(2);
    forgetTyped('k');
  });
});
