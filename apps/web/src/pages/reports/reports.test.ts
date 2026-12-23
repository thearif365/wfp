import { REPORTS, type AttendanceLine, type Me } from '@wfp/shared';
import { describe, expect, it } from 'vitest';
import { perPerson } from './AttendanceLinesPage';
import { reportsFor } from './ReportsPage';

const line = (id: string, date: string, overtime: number, overtimeStatus: string): AttendanceLine => ({
  date, category: 'labor', site: { id: 's', code: 'S01', name: 'Canal' }, project: null,
  employee: { id, number: id, name: id, designation: 'Mason' }, status: { code: 'P', name: 'Present' },
  hours: 8, overtime, overtimeStatus, decidedBy: null, note: null, remarks: null, sheet: 'submitted',
});
const user = (permissions: string[]) => ({ role: 'user', enabledModules: ['attendance', 'leave', 'medical', 'employees', 'payroll', 'reports'], sites: [{ id: 'b', permissions }] }) as unknown as Me;

describe('reports', () => {
  it('adds overtime up per person by state, most days first', () => {
    const p = perPerson([line('a', '2026-03-02', 2, 'approved'), line('b', '2026-03-02', 1, 'pending'), line('b', '2026-03-03', 1.5, 'refused'), line('a', '2026-03-04', 1, 'none')]);
    expect(p.map((x) => [x.employee.id, x.days, x.hours, x.approved, x.waiting, x.refused])).toEqual([['a', 2, 3, 3, 0, 0], ['b', 2, 2.5, 0, 1, 1.5]]);
  });

  it('lists every report of section 15, each only to those who may open it', () => {
    expect(REPORTS.length).toBeGreaterThanOrEqual(21);
    const boss = reportsFor(user(['reports.view', 'payroll.view', 'attendance.view', 'leave.view', 'medical.view', 'employees.view']));
    expect(boss).toHaveLength(REPORTS.length);
    const noPay = reportsFor(user(['reports.view', 'attendance.view'])).map((r) => r.key);
    expect(noPay).toContain('absent');
    expect(noPay).toContain('daily-cost');
    for (const k of ['deductions', 'advance-recoveries', 'site-comparison', 'wage-register', 'leave-register']) expect(noPay).not.toContain(k);
    expect(reportsFor(user(['attendance.view'])).map((r) => r.key)).not.toContain('absent');
  });
});
