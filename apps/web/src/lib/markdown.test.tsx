import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '@wfp/shared';
import manual from '../../../../docs/user-manual.md?raw';
import keeperEn from '../../../../docs/guide-timekeeper.md?raw';
import keeperUr from '../../../../docs/guide-timekeeper-ur.md?raw';
import { setDeviceLanguage } from './language';
import { headings, Markdown, parse, slug } from './markdown';

const person = (role: Me['role'], permissions: string[] = []): Me => ({
  role, enabledModules: ['projects', 'employees', 'attendance', 'leave', 'medical', 'payroll', 'reports'],
  sites: [{ id: 's', code: 'S', name: 'S', permissions }],
  user: { id: 'u', loginId: 'u', name: 'U', role, themeKey: null, screenSize: 'normal', favorites: [], createMenu: [] },
  company: { id: 'c', code: 'C', name: 'C', isDemo: false }, settings: {}, theme: { key: 'light', name: 'Light', tokens: {} },
});
let me: Me | null = person('company_owner');
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ me }) }));
const { HelpPage, guidesFor } = await import('@/pages/HelpPage');
const help = (path = '/help') => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[path]}><HelpPage /></MemoryRouter></QueryClientProvider>);

afterEach(() => { cleanup(); me = person('company_owner'); setDeviceLanguage('en'); });

describe('markdown for the user manual', () => {
  it('reads headings, nested lists with continued lines, tables and inline marks', () => {
    const md = '# Title\n\n## Signing in\n- Type your **User ID**\n  and password.\n  - Nested *one*\n- Second `code`\n\nA paragraph\non two lines.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n';
    const blocks = parse(md);
    expect(blocks.map((b) => b.t)).toEqual(['h', 'h', 'list', 'p', 'table']);
    render(<Markdown source={md} />);
    expect(screen.getByRole('heading', { name: 'Signing in' }).id).toBe('signing-in');
    expect(screen.getByText('User ID').tagName).toBe('STRONG');
    expect(screen.getByText('one').tagName).toBe('EM');
    expect(screen.getByText('code').tagName).toBe('CODE');
    expect(screen.getByText('A paragraph on two lines.')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('cell', { name: '2' })).toBeTruthy();
  });

  it('never makes a script link or raw HTML', () => {
    const { container } = render(<Markdown source={'[bad](javascript:alert(1)) <img src=x onerror=alert(1)> [ok](https://example.com)'} />);
    expect(container.querySelector('img')).toBeNull();
    const links = container.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('https://example.com');
  });

  it('the Help page shows the real manual with its contents', () => {
    help();
    const toc = headings(manual).filter((h) => h.level === 2);
    expect(toc.length).toBeGreaterThan(2);
    expect(screen.getByRole('navigation', { name: 'Contents' }).textContent).toContain(toc[0].text);
    expect(screen.getByRole('heading', { name: 'Signing in' })).toBeTruthy();
  });

  it('Find lists the parts of the manual that mention a word', () => {
    help();
    const box = screen.getByRole('searchbox', { name: 'Find in the manual' });
    fireEvent.change(box, { target: { value: 'timekeeper' } });
    const nav = screen.getByRole('navigation', { name: 'Contents' });
    expect(nav.textContent).toMatch(/Found in \d+ part/);
    expect(nav.textContent).toContain('Setting up the company');
    expect(nav.textContent).not.toContain('Finding things');
    fireEvent.change(box, { target: { value: 'zzqqxx' } });
    expect(nav.textContent).toContain('Nothing found');
    fireEvent.keyDown(box, { key: 'Escape' });
    expect((box as HTMLInputElement).value).toBe('');
  });

  it('ticks a checklist line and gives Urdu headings an id', () => {
    const { container } = render(<Markdown source={'- [ ] First **thing**\n- [x] Done already\n- Plain'} />);
    const boxes = container.querySelectorAll('input[type=checkbox]');
    expect(boxes).toHaveLength(2);
    expect((boxes[1] as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('thing').tagName).toBe('STRONG');
    fireEvent.click(boxes[0]);
    expect((boxes[0] as HTMLInputElement).checked).toBe(true);
    expect(slug('پہلا دن')).toBe('پہلا-دن');
    expect(slug('لاگ اِن')).toBe('لاگ-اِن');
    expect(slug('**Every** day: the attendance')).toBe('every-day-the-attendance');
  });

  it('each person sees the guides for their work; a timekeeper starts on theirs', () => {
    expect(guidesFor(person('company_owner'))).toEqual({ list: ['manual', 'timekeeper', 'hr', 'golive'], first: 'manual' });
    expect(guidesFor(person('user', ['attendance.view', 'attendance.edit']))).toEqual({ list: ['manual', 'timekeeper'], first: 'timekeeper' });
    expect(guidesFor(person('user', ['attendance.view', 'attendance.approve']))).toEqual({ list: ['manual', 'timekeeper', 'hr'], first: 'manual' });
    expect(guidesFor(person('user', ['payroll.view'])).list).toContain('hr');
    expect(guidesFor(person('platform_owner')).list).toEqual(['manual', 'timekeeper', 'hr', 'golive']);
  });

  it('the timekeeper guide opens in the phone\'s language, Urdu right to left, and can be switched', () => {
    setDeviceLanguage('ur');
    me = person('user', ['attendance.view', 'attendance.edit']);
    help();
    expect(screen.queryByRole('radio', { name: 'HR guide' })).toBeNull();
    const first = headings(keeperUr).find((h) => h.level === 2)!;
    const heading = screen.getByRole('heading', { name: first.text });
    expect(heading.closest('article')?.getAttribute('dir')).toBe('rtl');
    expect(screen.getByRole('navigation', { name: 'Contents' }).textContent).toContain(first.text);
    fireEvent.click(screen.getByRole('radio', { name: 'English' }));
    expect(screen.getByRole('heading', { name: headings(keeperEn).find((h) => h.level === 2)!.text }).closest('article')?.getAttribute('dir')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'User manual' }));
    expect(screen.getByRole('heading', { name: 'Signing in' })).toBeTruthy();
  });

  it('the Super Administrator opens the go-live checklist with boxes to tick', () => {
    help('/help?guide=golive');
    expect(screen.getByRole('heading', { name: 'Go-live checklist', level: 1 })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '1. The installation (platform owner)' })).toBeTruthy();
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(20);
    fireEvent.click(screen.getByRole('radio', { name: 'HR guide' }));
    expect(screen.getByRole('heading', { name: 'Every morning' })).toBeTruthy();
  });

  it('a guide the person may not see opens the manual instead', () => {
    me = person('user', ['attendance.view']);
    help('/help?guide=golive');
    expect(screen.getByRole('heading', { name: 'Signing in' })).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });
});
