import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { Me } from '@wfp/shared';

const me: Me = {
  role: 'company_owner', enabledModules: ['projects'], sites: [],
  user: { id: 'u', loginId: 'o', name: 'Owner', role: 'company_owner', themeKey: null, screenSize: 'normal', favorites: [], createMenu: [] },
  company: { id: 'c', code: 'C', name: 'C', isDemo: false }, settings: {}, theme: { key: 'light', name: 'Light', tokens: {} },
};
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ me }) }));

const { GlobalSearch } = await import('./GlobalSearch');

describe('universal search box', () => {
  it('offers matching pages at once, and Ctrl+K focuses it', () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><GlobalSearch /></MemoryRouter></QueryClientProvider>);
    const box = screen.getByLabelText('Search everything');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(document.activeElement).toBe(box);
    fireEvent.change(box, { target: { value: 'site' } });
    expect(screen.getByText('Pages')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Sites/ })).toBeInTheDocument();
  });
});
