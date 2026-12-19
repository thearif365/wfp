import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TopNav } from './TopNav';

const home = { to: '/', label: 'Home', icon: 'House' };
const groups = [
  { key: 'time', label: 'Attendance', items: [{ to: '/attendance/history', label: 'History', icon: 'FileText' }, { to: '/attendance/pending', label: 'Pending', icon: 'BookOpen' }] },
  { key: 'payroll', label: 'Payroll', items: [{ to: '/payroll/labor', label: 'Labor Payroll', icon: 'ClipboardPen' }] },
];
const favs = (on: string[] = []) => ({ paths: on, isFavorite: (to: string) => on.includes(to), toggle: vi.fn(), move: vi.fn() });

const show = (path: string, f = favs(), favorites: typeof groups[0]['items'] = []) =>
  render(<MemoryRouter initialEntries={[path]}><TopNav home={home} groups={groups} favorites={favorites} favs={f as never} /></MemoryRouter>);

describe('menu across the top', () => {
  afterEach(cleanup);

  it('shows Home and one drop-down per group; the group of the open page is marked', () => {
    show('/attendance/pending');
    expect(screen.getByRole('link', { name: 'Home' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Attendance' }).className).toContain('active');
    expect(screen.getByRole('button', { name: 'Payroll' }).className).not.toContain('active');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens a group with its pages and stars; Escape closes it', () => {
    const f = favs();
    show('/', f);
    fireEvent.click(screen.getByRole('button', { name: 'Attendance' }));
    const menu = screen.getByRole('menu', { name: 'Attendance' });
    expect(menu.querySelectorAll('a')).toHaveLength(2);
    expect(screen.getByRole('menuitem', { name: 'Pending' }).getAttribute('href')).toBe('/attendance/pending');
    fireEvent.click(screen.getByRole('button', { name: 'Add History to Favourites' }));
    expect(f.toggle).toHaveBeenCalledWith('/attendance/history');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('adds a Favourites drop-down when the user has starred pages', () => {
    show('/', favs(['/payroll/labor']), [groups[1]!.items[0]!]);
    fireEvent.click(screen.getByRole('button', { name: 'Favourites' }));
    expect(screen.getByRole('menuitem', { name: 'Labor Payroll' })).toBeTruthy();
  });
});
