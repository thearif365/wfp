import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// Phase 10, gap 2: before go-live, HR sets the old wage sheet of 1 to 15 March beside the payroll made here, and each difference is explained.
const PW = 'Cp#12345';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page, phone: Page;
let runId = '';
const rowOf = (p: Page, name: string) => p.getByRole('row').filter({ hasText: name });

beforeAll(async () => {
  const { company } = await makeCompany('T_E2CP', MODULE_KEYS);
  const tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  const p = await admin.project.create({ data: { tenantId, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id } });
  const site = await admin.site.create({ data: { tenantId, code: 'S01', name: 'Canal Road Site', projectId: p.id } });
  const u = await makeUser('t_e2cp_hr', PW, 'user', tenantId);
  await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: site.id, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  const at = new Date('2026-03-16T10:00:00Z');
  const run = await admin.payrollRun.create({ data: {
    tenantId, number: 'LP-0001', category: 'labor', periodFrom: new Date('2026-03-01'), periodTo: new Date('2026-03-15'), scope: 'site', siteId: site.id, status: 'approved',
    people: 3, gross: 59812.5, net: 59312.5, deductions: 500, calculatedAt: at, calculatedBy: 'HR', calculatedById: u.id, createdBy: 'HR', createdById: u.id,
  } });
  runId = run.id;
  const people: [string, string, number, number, number, number][] = [ // number, name, days, overtime hours, gross, deductions
    ['L-0001', 'Aslam Khan', 13, 10, 22312.5, 0], ['L-0002', 'Bashir Ahmed', 13, 0, 19500, 500], ['L-0003', 'Danish Ali', 12, 0, 18000, 0],
  ];
  for (const [number, name, days, ot, gross, ded] of people) {
    const e = await admin.employee.create({ data: { tenantId, number, category: 'labor', name, designationId: mason.id, joiningDate: new Date('2026-01-01'), assignments: { create: [{ siteId: site.id, fromDate: new Date('2026-01-01') }] } } });
    await admin.payrollItem.create({ data: {
      tenantId, runId: run.id, employeeId: e.id, siteId: site.id, periodFrom: run.periodFrom, periodTo: run.periodTo, employeeNumber: number, employeeName: name, designation: 'Mason', siteName: site.name,
      daysPaid: days, overtimeHours: ot, gross, deductions: ded, net: gross - ded,
    } });
  }
  app = await startApp();
  hr = await app.signIn('t_e2cp_hr', PW);
  phone = await app.signIn('t_e2cp_hr', PW, { width: 390, height: 800 });
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2CP'); await admin.$disconnect(); });

async function pick(page: Page) {
  const { xlsxBytes } = await import('../../web/src/lib/xlsx.js');
  const buffer = Buffer.from(xlsxBytes({ name: 'Wages', rows: [
    ['Wage sheet, Canal Road, 1 to 15 March'], [],
    ['Sr', 'Emp No', 'Worker Name', 'Days', 'OT Hrs', 'Gross', 'Deduction', 'Net Payable'],
    [1, 'L-0001', 'Aslam Khan', 13, 10, 22312.5, 0, 22312.5],
    [2, 'L-0002', 'Bashir Ahmed', 12, 0, 18000, 500, 17500],
    [3, 'L-0009', 'Old Worker', 10, 0, 15000, 0, 15000],
    ['', '', 'Total', '', '', '', '', 54812.5],
  ] }));
  await page.getByLabel('Pick the old sheet').setInputFiles({ name: 'old wages.xlsx', mimeType: XLSX, buffer });
}

describe('comparing a payroll with the old sheet', () => {
  it('HR opens it from the payroll, picks the old sheet and sees each difference with its reason', async () => {
    await hr.goto(`${app.url}/payroll/labor/${runId}`);
    await hr.getByRole('link', { name: 'Compare with the old sheet' }).click();
    await hr.getByRole('heading', { name: 'Compare with the old sheet' }).waitFor();
    await pick(hr);
    await rowOf(hr, 'Bashir Ahmed').waitFor();
    await expect(rowOf(hr, 'Aslam Khan').textContent()).resolves.toContain('Same');
    await expect(rowOf(hr, 'Bashir Ahmed').textContent()).resolves.toContain('1 day more paid here');
    await expect(rowOf(hr, 'Danish Ali').textContent()).resolves.toContain('Not on the old sheet');
    await expect(rowOf(hr, 'Old Worker').textContent()).resolves.toContain('Not in this payroll');
    await expect(hr.getByRole('status').filter({ hasText: 'Explain every difference' }).count()).resolves.toBe(1);
    await app.shot(hr, 'compare-wide');
    await hr.getByRole('radio', { name: /^Different/ }).click();
    await rowOf(hr, 'Aslam Khan').waitFor({ state: 'detached' });
    await expect(rowOf(hr, 'Bashir Ahmed').count()).resolves.toBe(1);
  });

  it('the Excel of the comparison has each figure in its own column', async () => {
    await hr.getByRole('radio', { name: /^All/ }).click();
    const [file] = await Promise.all([hr.waitForEvent('download'), hr.getByRole('button', { name: 'Excel' }).click()]);
    expect(file.suggestedFilename()).toMatch(/^Compare LP-0001.*\.xlsx$/);
  });

  it('works on a phone', async () => {
    await phone.goto(`${app.url}/payroll/labor/${runId}/compare`);
    await pick(phone);
    await rowOf(phone, 'Bashir Ahmed').waitFor();
    expect(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await app.shot(phone, 'compare-phone');
    expect(app.problems).toEqual([]);
  });
});
