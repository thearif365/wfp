import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GETTING_READY, type GettingReady } from '@wfp/shared';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GettingReadyList } from './HomePage';

let data: GettingReady;
const make = (done: string[], show = true): GettingReady => ({ show, items: GETTING_READY.map((i) => ({ ...i, done: done.includes(i.key) })) });
const putMock = vi.fn((_path: string, body: { show: boolean }) => Promise.resolve({ ...data, show: body.show }));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  get: () => Promise.resolve(data),
  put: (path: string, body: { show: boolean }) => putMock(path, body),
}));
afterEach(() => { cleanup(); putMock.mockClear(); });

const show = () => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><GettingReadyList /></MemoryRouter></QueryClientProvider>);

describe('Getting ready on Home', () => {
  it('lists what is left, with links, and counts what is done', async () => {
    data = make(['profile', 'users']);
    show();
    expect(await screen.findByRole('heading', { name: 'Getting ready' })).toBeTruthy();
    expect(screen.getByText(`2 of ${GETTING_READY.length} done`)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Employees' }).getAttribute('href')).toBe('/employees/labor');
    expect(screen.getByRole('link', { name: 'Company profile' }).closest('li')?.className).toBe('done');
    expect(screen.getByRole('link', { name: 'First backup' }).closest('li')?.className).toBe('');
  });

  it('says when everything is in place', async () => {
    data = make(GETTING_READY.map((i) => i.key));
    show();
    expect(await screen.findByRole('heading', { name: 'Ready to go' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go-live checklist' }).getAttribute('href')).toBe('/help?guide=golive');
  });

  it('Hide switches it off, and a hidden list shows nothing', async () => {
    data = make([]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Hide this list' }));
    await waitFor(() => expect(putMock).toHaveBeenCalledWith('/api/v1/getting-ready', { show: false }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Getting ready' })).toBeNull());
  });
});
