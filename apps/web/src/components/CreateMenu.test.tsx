import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Me } from '@wfp/shared';
import { useState } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowedActions, createColumns } from '@/lib/create';
import { CreateMenu } from './CreateMenu';
import { ListHeader } from './ui';

const owner: Me = {
  role: 'company_owner', enabledModules: ['projects', 'employees', 'attendance'], sites: [{ id: 'b', code: 'B', name: 'B', permissions: [] }],
  user: { id: 'u-create', loginId: 'o', name: 'Owner', role: 'company_owner', themeKey: null, screenSize: 'normal', favorites: [], createMenu: [] },
  company: { id: 'c', code: 'C', name: 'Build Co', isDemo: false }, settings: {}, theme: { key: 'light', name: 'Light', tokens: {} },
};
let me: Me = owner;
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ me }) }));
const putMock = vi.fn((_path: string, _body: unknown) => Promise.resolve([] as unknown));
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), put: (path: string, body: unknown) => putMock(path, body) }));

afterEach(() => { cleanup(); putMock.mockClear(); me = owner; });

function Where() { const l = useLocation(); return <div data-testid="where">{l.pathname}{l.search}</div>; }
const renderMenu = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><CreateMenu /><Where /></MemoryRouter>
  </QueryClientProvider>,
);

describe('Create menu', () => {
  it('offers only what this person may make, in columns by menu group', () => {
    const keys = allowedActions(owner).map((a) => a.key);
    expect(keys).toEqual(expect.arrayContaining(['site', 'user', 'backup']));
    expect(keys).not.toContain('company');    // platform only
    const clerk: Me = { ...owner, role: 'user', sites: [{ id: 'b', code: 'B', name: 'B', permissions: ['attendance.edit'] }] };
    expect(allowedActions(clerk).map((a) => a.key)).not.toContain('user');
    expect(createColumns(owner, []).map((c) => c.label)).toEqual(['Workforce', 'Attendance & Leave', 'Setup']);
    // A saved choice that no longer applies falls back to everything.
    expect(createColumns(owner, ['company']).flatMap((c) => c.actions.map((a) => a.key))).toEqual(keys);
  });

  it('opens, and a click goes to the new entry', () => {
    renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getByText('Setup')).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Site' }));
    expect(screen.getByTestId('where').textContent).toBe('/projects?add=site');
  });

  it('the person picks what it shows; the choice is saved', () => {
    renderMenu();
    fireEvent.keyDown(window, { key: 'c', altKey: true });
    fireEvent.click(screen.getByRole('button', { name: /Choose items/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Untick all' }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Site' }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'User' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(putMock).toHaveBeenCalledWith('/api/v1/auth/me/create-menu', { keys: ['site', 'user'] });
  });

  it('shows only the chosen items', () => {
    me = { ...owner, user: { ...owner.user, createMenu: ['site'] } };
    renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['Site']);
  });
});

describe('?add=1 opens the Add form of a list page', () => {
  function Page() {
    const [open, setOpen] = useState(false);
    return <><ListHeader title="Things" search="" onSearch={() => undefined} onAdd={() => setOpen(true)} />{open && <p>Add form open</p>}<Where /></>;
  }
  it('opens once and removes the parameter', async () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/things?add=1']}><Routes><Route path="/things" element={<Page />} /></Routes></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText('Add form open')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/things');
  });
});
