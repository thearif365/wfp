import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Me } from '@wfp/shared';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { favoriteItems, moved, toggled } from './favorites';

const me: Me = {
  role: 'company_owner', enabledModules: ['attendance'], sites: [],
  user: { id: 'u-fav', loginId: 'o', name: 'Owner', role: 'company_owner', themeKey: null, screenSize: 'normal', favorites: ['/attendance/history', '/gone-page', '/lists'], createMenu: [] },
  company: { id: 'c', code: 'C', name: 'Build Co', isDemo: false }, settings: {}, theme: { key: 'light', name: 'Light', tokens: {} },
};

vi.mock('./auth', () => ({ useAuth: () => ({ me, logout: vi.fn() }) }));
const putMock = vi.fn((_path: string, _body: unknown) => Promise.resolve([] as unknown));
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), put: (path: string, body: unknown) => putMock(path, body) }));

afterEach(() => { cleanup(); putMock.mockClear(); });

describe('favourites', () => {
  it('adds, removes and reorders', () => {
    expect(toggled(['/a'], '/b')).toEqual(['/a', '/b']);
    expect(toggled(['/a', '/b'], '/a')).toEqual(['/b']);
    expect(moved(['/a', '/b', '/c'], '/a', '/c')).toEqual(['/b', '/c', '/a']);
    expect(moved(['/a', '/b', '/c'], '/c', '/a')).toEqual(['/c', '/a', '/b']);
    expect(moved(['/a', '/b'], '/x', '/a')).toEqual(['/a', '/b']);
  });

  it('shows only pages the user can still open, in the saved order', () => {
    const items = favoriteItems(['/b', '/gone', '/a'], [{ to: '/a', label: 'A', icon: 'X' }, { to: '/b', label: 'B', icon: 'X' }]);
    expect(items.map((i) => i.label)).toEqual(['B', 'A']);
  });

  it('the menu has a Favourites section at the top, and a star on every page saves the change', async () => {
    const { Shell } = await import('@/layouts/Shell');
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Shell /></MemoryRouter></QueryClientProvider>);
    const nav = screen.getByRole('navigation');
    const favGroup = within(nav).getByText('Favourites').closest('.nav-group') as HTMLElement;
    expect([...favGroup.querySelectorAll('.nav-label')].map((n) => n.textContent)).toEqual(['Attendance History', 'Lists']);
    fireEvent.click(within(nav).getByRole('button', { name: 'Add Users to Favourites' }));
    expect(putMock).toHaveBeenCalledWith('/api/v1/auth/me/favorites', { paths: ['/attendance/history', '/gone-page', '/lists', '/users'] });
    fireEvent.click(within(favGroup).getByRole('button', { name: 'Remove Lists from Favourites' }));
    expect(putMock).toHaveBeenLastCalledWith('/api/v1/auth/me/favorites', { paths: ['/attendance/history', '/gone-page'] });
  }, 20_000); // loads the whole menu the first time
});
