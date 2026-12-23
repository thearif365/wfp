import { addDays, MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// Phase 10, gap 1: the leave and medical leave registers, attendance history and payroll history filter by project.
// Two projects: Canal Road Housing (Canal Road Site) and River Bridge (River Side). One person on leave at each.
const PW = 'Rf#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page;
const today = todayIn('Asia/Karachi'), day = addDays(`${today.slice(0, 7)}-01`, 1);
const rowOf = (p: Page, name: string) => p.getByRole('row').filter({ hasText: name });

beforeAll(async () => {
  const { company } = await makeCompany('T_E2RF', MODULE_KEYS);
  const tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  const paid = await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, meaning: 'paid_leave' } });
  const sites: string[] = [];
  for (const [code, name, site, person] of [['CANAL', 'Canal Road Housing', 'Canal Road Site', 'Aslam Khan'], ['RIVER', 'River Bridge', 'River Side', 'Bashir Ahmed']] as const) {
    const p = await admin.project.create({ data: { tenantId, code, name, statusId: status.id } });
    const s = await admin.site.create({ data: { tenantId, code: `S-${code}`, name: site, projectId: p.id } });
    sites.push(s.id);
    const e = await admin.employee.create({ data: { tenantId, number: `L-${code}`, category: 'labor', name: person, designationId: mason.id, joiningDate: new Date('2026-01-01'), assignments: { create: [{ siteId: s.id, fromDate: new Date('2026-01-01') }] } } });
    const at = new Date(`${day}T13:00:00Z`);
    const sheet = await admin.attendanceDay.create({ data: { tenantId, siteId: s.id, date: new Date(day), category: 'labor', status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
    await admin.attendanceEntry.create({ data: { tenantId, dayId: sheet.id, date: new Date(day), employeeId: e.id, statusId: paid.id, hours: 0, overtime: 0, overtimeStatus: 'none' } });
  }
  const u = await makeUser('t_e2rf_hr', PW, 'user', tenantId);
  for (const s of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: s, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  app = await startApp();
  hr = await app.signIn('t_e2rf_hr', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2RF'); await admin.$disconnect(); });

describe('the older registers filter by project', () => {
  it('the leave register keeps to the project picked, and says so on the print', async () => {
    await hr.goto(`${app.url}/leave?tab=register`);
    await rowOf(hr, 'Bashir Ahmed').waitFor();
    await expect(rowOf(hr, 'Aslam Khan').count()).resolves.toBe(1);
    await hr.getByRole('combobox', { name: 'Project', exact: true }).selectOption({ label: 'River Bridge' });
    await rowOf(hr, 'Aslam Khan').waitFor({ state: 'detached' });
    await expect(rowOf(hr, 'Bashir Ahmed').count()).resolves.toBe(1);
    await expect(hr.title()).resolves.toContain('River Bridge');
    await app.shot(hr, 'register-filters-leave');
    // once a site is picked, the site names its project: the box goes away
    await hr.getByRole('combobox', { name: 'Site', exact: true }).selectOption({ label: 'Canal Road Site' });
    await rowOf(hr, 'Aslam Khan').waitFor();
    await expect(hr.getByRole('combobox', { name: 'Project', exact: true }).count()).resolves.toBe(0);
  });

  it('attendance history keeps to the project picked', async () => {
    await hr.goto(`${app.url}/attendance/history`);
    await rowOf(hr, 'River Side').first().waitFor();
    await hr.getByRole('combobox', { name: 'Project', exact: true }).selectOption({ label: 'Canal Road Housing' });
    await rowOf(hr, 'River Side').first().waitFor({ state: 'detached' });
    await expect(rowOf(hr, 'Canal Road Site').count()).resolves.toBeGreaterThan(0);
  });

  it('payroll history offers the project box too', async () => {
    await hr.goto(`${app.url}/payroll/history`);
    await hr.getByRole('combobox', { name: 'Project', exact: true }).waitFor();
    expect(app.problems).toEqual([]);
  });
});
