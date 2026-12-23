import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Me } from '@wfp/shared';

const me: Me = {
  role: 'company_owner', enabledModules: ['expenses'],
  sites: [{ id: 'ho', code: 'HO', name: 'Head Office', permissions: [] }, { id: 'f1', code: 'S01', name: 'Canal Road', permissions: [] }],
  user: { id: 'u-site-test', loginId: 'o', name: 'Owner', role: 'company_owner', themeKey: null, screenSize: 'normal', favorites: [], createMenu: [] },
  company: { id: 'c', code: 'C', name: 'C', isDemo: false }, settings: {}, theme: { key: 'light', name: 'Light', tokens: {} },
};
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ me }) }));

const { SiteField } = await import('./SiteField');
const { writeWorkSite } = await import('@/lib/workSite');

describe('site box on forms', () => {
  it('is hidden when the entry is in the site picked at the top, shown with All sites', () => {
    act(() => writeWorkSite('u-site-test', 'f1'));
    const { rerender } = render(<SiteField value="f1" onChange={() => undefined} sites={me.sites} />);
    expect(screen.queryByText('Site')).toBeNull();
    // An entry of another site still shows its site.
    rerender(<SiteField value="ho" onChange={() => undefined} sites={me.sites} />);
    expect(screen.getByText('Site')).toBeInTheDocument();
    act(() => writeWorkSite('u-site-test', ''));
    rerender(<SiteField value="f1" onChange={() => undefined} sites={me.sites} />);
    expect(screen.getByText('Site')).toBeInTheDocument();
  });
});
