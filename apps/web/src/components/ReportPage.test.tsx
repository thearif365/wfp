import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REPORTS, type Me } from '@wfp/shared';

// The frame is tested with two made-up reports.
const made = { icon: 'X', area: 'Attendance' as const, about: 'About', keywords: '', module: 'reports' as const };
REPORTS.push({ ...made, key: 't-range', path: '/reports/t-range', label: 'Register', range: true }, { ...made, key: 't-date', path: '/reports/t-date', label: 'Balances', range: false });

const me = {
  role: 'company_owner', enabledModules: ['reports'], settings: {},
  sites: [{ id: 'b1', code: 'B1', name: 'Site 1', permissions: ['reports.view'] }, { id: 'b2', code: 'B2', name: 'Site 2', permissions: ['reports.view'] }],
  user: { id: 'u-report-test', loginId: 'o', name: 'Owner', role: 'company_owner', themeKey: null },
  company: { id: 'c', code: 'C', name: 'Build Co' },
} as unknown as Me;
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ me }) }));
const download = vi.fn();
vi.mock('@/lib/share', () => ({ saveBlob: (...a: unknown[]) => download(...a), sendFile: vi.fn() }));

const { ReportPage } = await import('./ReportPage');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
afterEach(cleanup);

describe('report frame', () => {
  it('shows the dates and site filters, a heading for paper, and exports the rows', () => {
    render(
      <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/reports/t-range?from=2026-12-01&to=2026-12-10']}>
        <ReportPage report="t-range" rows={() => [['a', 1]]}><p>body</p></ReportPage>
      </MemoryRouter></QueryClientProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Register' })).toBeTruthy();
    expect(screen.getByText('From')).toBeTruthy();
    expect(screen.getByLabelText('Site')).toBeTruthy();
    expect(document.querySelector('.print-head')?.textContent).toContain('Register · 01/12/2026 to 10/12/2026 · All sites');
    expect(screen.getByText('body')).toBeTruthy();
    fireEvent.click(screen.getByText('Excel'));
    expect(download).toHaveBeenCalledWith(expect.any(Blob), 'Register - 01-12-2026 to 10-12-2026 - All sites.xlsx');
  });

  it('a report on one date asks for that date; nothing to show disables print and export', () => {
    render(
      <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/reports/t-date?date=2026-12-10']}>
        <ReportPage report="t-date" mode="date" empty emptyText="Nothing yet." rows={() => []} />
      </MemoryRouter></QueryClientProvider>,
    );
    expect(screen.getByText('On')).toBeTruthy();
    expect(screen.getByText('Nothing yet.')).toBeTruthy();
    for (const b of ['Print', 'PDF', 'Excel', 'Email']) expect((screen.getByText(b).closest('button') as HTMLButtonElement).disabled).toBe(true);
  });
});
