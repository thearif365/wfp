import { MODULE_KEYS, rolePermissions, type Me } from '@wfp/shared';
import { describe, expect, it } from 'vitest';
import { buildNav } from './nav';

const base: Me = {
  role: 'company_owner', enabledModules: ['employees', 'attendance', 'payroll'], sites: [],
  user: { id: 'u', loginId: 'o', name: 'Owner', role: 'company_owner', themeKey: null, screenSize: 'normal', favorites: [], createMenu: [] },
  company: { id: 'c', code: 'C', name: 'C', isDemo: false }, settings: {}, theme: { key: 'light', name: 'Light', tokens: {} },
};

describe('menu', () => {
  it('groups modules by their registry group, in group order, with icons', () => {
    const { groups } = buildNav(base);
    expect(groups.map((g) => g.label)).toEqual(['Workforce', 'Attendance & Leave', 'Payroll', 'Setup']);
    expect(groups[0].items.map((i) => i.to)).toEqual(['/employees/labor', '/employees/staff', '/employees/transfers']);
    expect(groups[0].items[0]).toEqual(expect.objectContaining({ icon: 'Hammer' }));
    expect(groups[3].items.map((i) => i.label)).toEqual(['Settings', 'HR and Payroll Rules', 'Which Rule Applies?', 'Public Holidays', 'Attendance Statuses', 'Company', 'Users', 'Lists', 'Number formats', 'Audit log', 'Backups']);
  });

  it('a user sees only modules they can view, and no setup', () => {
    const { groups } = buildNav({ ...base, role: 'user', sites: [{ id: 'b', code: 'B', name: 'B', permissions: ['attendance.view'] }] });
    expect(groups.map((g) => g.label)).toEqual(['Attendance & Leave']);
    // The entry page needs "Add", so a view-only user does not get it.
    expect(groups[0].items.map((i) => i.to)).not.toContain('/attendance/daily');
  });

  it('HR gets the rules, holidays and statuses under Setup, and nothing else there', () => {
    const me: Me = { ...base, role: 'user', enabledModules: MODULE_KEYS, sites: [{ id: 'b', code: 'B', name: 'B', permissions: rolePermissions('hr-manager', MODULE_KEYS) }] };
    expect(buildNav(me).groups.find((g) => g.key === 'setup')?.items.map((i) => i.to)).toEqual(['/rules', '/which-rule', '/holidays', '/attendance-statuses']);
    expect(buildNav(me).groups.flatMap((g) => g.items.map((i) => i.to))).toContain('/attendance/overtime');
  });

  it('payroll pages are ready (Staff Payroll was finished early in Phase 8); the reports pages of Phase 9 are marked built', () => {
    const items = buildNav({ ...base, enabledModules: MODULE_KEYS }).groups.flatMap((g) => g.items);
    const note = (to: string) => items.find((i) => i.to === to)?.note;
    expect(['/payroll/labor', '/payroll/staff', '/payroll/approval', '/payroll/history', '/payroll/advances'].map(note)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(['/reports', '/reports/daily-cost', '/reports/site-comparison', '/reports/monthly-expenses'].map(note)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('the platform owner gets the Platform group only', () => {
    const { groups } = buildNav({ ...base, role: 'platform_owner', company: null });
    expect(groups.map((g) => g.label)).toEqual(['Platform']);
  });

  it('a timekeeper gets attendance and the employee list, and no payroll or setup', () => {
    const me: Me = { ...base, role: 'user', enabledModules: MODULE_KEYS, sites: [{ id: 'b', code: 'B', name: 'B', permissions: rolePermissions('timekeeper', MODULE_KEYS) }] };
    const { groups } = buildNav(me);
    expect(groups.map((g) => g.label)).toEqual(['Workforce', 'Attendance & Leave']);
    const pages = groups[1].items.map((i) => i.to);
    expect(pages).toEqual(expect.arrayContaining(['/attendance/daily', '/attendance/corrections']));
    expect(pages).not.toContain('/attendance/overtime'); // only for those who may approve
  });
});
