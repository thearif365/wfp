import { MODULE_KEYS, type PayrollRunDetail } from '@wfp/shared';
import fs from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from '../tests/helpers';
import { startApp } from './browser';

// Reports: every report in one place; absent employees and the overtime register from attendance; overtime paid, deductions and
// advances from finalized payroll; monthly expenses. Filters by person, Excel, the search box, a phone.
const PW = 'Rp#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page, phone: Page;
let tenantId = '';
const MARCH = 'from=2026-03-01&to=2026-03-31';
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

beforeAll(async () => {
  const { company } = await makeCompany('T_E2RP', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const S = Object.fromEntries((await admin.attendanceStatus.findMany({ where: { tenantId } })).map((s) => [s.code, s.id]));
  const absentId = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, meaning: 'absent' } })).id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Canal Housing', statusId } })).id;
  const canal = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road Site' } })).id;
  const ring = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Ring Road Site' } })).id;
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } });
  const hrUser = await makeUser('t_e2rp_hr', PW, 'company_owner', tenantId);
  const ids: Record<string, string> = {};
  for (const [number, name, siteId, pay] of [['L-0001', 'Aslam Pervez', canal, 1500], ['L-0002', 'Javed Iqbal', ring, 1300]] as const) {
    const id = (await admin.employee.create({ data: {
      tenantId, number, category: 'labor', name, designationId: mason.id, joiningDate: new Date('2026-01-01'),
      assignments: { create: [{ siteId, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: pay, setBy: 'Test' }] },
    } })).id;
    ids[number] = id;
    for (let d = 1; d <= 15; d += 1) {
      const date = `2026-03-${String(d).padStart(2, '0')}`, day0 = new Date(`${date}T00:00:00Z`), at = new Date(`${date}T13:00:00Z`);
      if (day0.getUTCDay() === 0) continue;
      // Aslam: absent on 3 March, 2 hours overtime approved on 2 March, 1 hour waiting on 4 March. Javed: absent on 5 March.
      const absent = (number === 'L-0001' && d === 3) || (number === 'L-0002' && d === 5);
      const ot = number === 'L-0001' && d === 2 ? 2 : number === 'L-0001' && d === 4 ? 1 : 0;
      const where = { tenantId_siteId_date_category: { tenantId, siteId, date: day0, category: 'labor' as const } };
      const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId, date: day0, category: 'labor', status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
      await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId: id, statusId: absent ? absentId : S.P!, hours: absent ? 0 : 8, overtime: ot, overtimeStatus: ot === 2 ? 'approved' : ot ? 'pending' : 'none' } });
    }
  }
  await admin.advance.create({ data: { tenantId, number: 'ADV-1', employeeId: ids['L-0001']!, siteId: canal, givenOn: new Date('2026-02-25'), amount: 5000, how: 'all', startsOn: new Date('2026-03-01'), reason: 'Family need', givenBy: 'HR', givenById: hrUser.id } });
  await admin.payrollAdjustment.create({ data: { tenantId, employeeId: ids['L-0001']!, kind: 'deduction', amount: 700, forDate: new Date('2026-03-10'), reason: 'Lost helmet', madeBy: 'HR', madeById: hrUser.id } });
  const api = createApp(), auth = await signIn(api, 't_e2rp_hr', PW);
  for (const siteId of [canal, ring]) {
    const run = (await request(api).post('/api/v1/payroll/runs').set('Authorization', auth).send({ category: 'labor', date: '2026-03-05', scope: 'site', siteId })).body.data as PayrollRunDetail;
    for (const step of ['submit', 'approve', 'finalize']) expect((await request(api).post(`/api/v1/payroll/runs/${run.id}/${step}`).set('Authorization', auth)).status).toBe(200);
  }
  app = await startApp();
  hr = await app.signIn('t_e2rp_hr', PW);
  phone = await app.signIn('t_e2rp_hr', PW, { width: 390, height: 800 });
}, 120_000);
afterAll(async () => { await app?.stop(); await dropCompany('T_E2RP'); await admin.$disconnect(); });

describe('reports', () => {
  it('lists every report by area, and opens absent employees with one person picked', async () => {
    await hr.goto(`${app.url}/reports?${MARCH}`);
    await hr.getByRole('heading', { name: 'Reports', exact: true }).waitFor();
    for (const area of ['Attendance', 'Payroll', 'Management']) await hr.getByRole('region', { name: area }).waitFor();
    expect(await hr.locator('.report-card').count()).toBeGreaterThanOrEqual(21);
    await app.shot(hr, 'rp1-reports-home');
    await hr.getByRole('link', { name: /Absent Employees/ }).click();
    await hr.getByRole('heading', { name: 'Absent Employees' }).waitFor();
    await hr.getByRole('row', { name: /Aslam Pervez/ }).waitFor();
    await hr.getByRole('row', { name: /Javed Iqbal/ }).waitFor();
    await hr.getByRole('button', { name: 'Aslam Pervez' }).click();
    await hr.getByRole('button', { name: /Show everyone/ }).waitFor();
    expect(await hr.getByRole('row', { name: /Javed Iqbal/ }).count()).toBe(0);
    await hr.getByRole('button', { name: /Show everyone/ }).click();
    await hr.getByRole('radio', { name: 'Per person' }).click();
    await hr.getByRole('row', { name: /Javed Iqbal/ }).waitFor();
    const [file] = await Promise.all([hr.waitForEvent('download'), hr.getByRole('button', { name: 'Excel', exact: true }).click()]);
    expect(file.suggestedFilename()).toMatch(/^Absent Employees/);
    expect(fs.readFileSync(await file.path(), 'utf8')).toContain('Days absent');
    await app.shot(hr, 'rp2-absent');
  });

  it('the overtime register shows what was approved and what waits', async () => {
    await hr.goto(`${app.url}/reports/overtime?${MARCH}`);
    await hr.getByRole('heading', { name: 'Overtime Register' }).waitFor();
    await hr.getByRole('row', { name: /02\/03\/2026/ }).getByText('Approved').waitFor();
    await hr.getByRole('row', { name: /04\/03\/2026/ }).getByText('Waits').waitFor();
    await app.shot(hr, 'rp3-overtime-register');
  });

  it('from finalized payroll: overtime paid, deductions, advances and the months', async () => {
    await hr.goto(`${app.url}/reports/overtime-pay?${MARCH}`);
    await hr.getByRole('heading', { name: 'Overtime Payments' }).waitFor();
    await hr.locator('dl.month-sums').getByText('562.50').waitFor();
    await hr.goto(`${app.url}/reports/deductions?${MARCH}`);
    await hr.locator('dl.month-sums').getByText('700.00').waitFor();
    await hr.goto(`${app.url}/reports/advance-recoveries?${MARCH}`);
    await hr.getByRole('row', { name: /Aslam Pervez/ }).getByText('Advance ADV-1').waitFor();
    await hr.locator('dl.month-sums').getByText('5,000.00').waitFor();
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'rp4-advance-recoveries');
    await hr.goto(`${app.url}/reports/monthly-expenses?from=2026-01-01&to=2026-03-31`);
    await hr.getByRole('heading', { name: 'Monthly Workforce Expenses' }).waitFor();
    await hr.getByRole('row', { name: /Mar 2026/ }).waitFor();
    await app.shot(hr, 'rp5-monthly-expenses');
  });

  it('the search box finds a report that is not in the menu', async () => {
    await hr.goto(app.url);
    await hr.getByRole('combobox', { name: 'Search everything' }).or(hr.getByLabel('Search everything')).first().fill('advance recov');
    await hr.getByRole('option', { name: /Advance Recoveries/ }).click();
    await hr.getByRole('heading', { name: 'Advance Recoveries' }).waitFor();
  });

  it('on a phone the reports read as cards', async () => {
    await phone.goto(`${app.url}/reports`);
    await phone.getByRole('region', { name: 'Payroll' }).waitFor();
    expect(await wide(phone)).toBeLessThanOrEqual(0);
    await app.shot(phone, 'rp6-reports-phone');
    await phone.goto(`${app.url}/reports/absent?${MARCH}`);
    await phone.getByRole('row', { name: /Aslam Pervez/ }).waitFor();
    expect(await wide(phone)).toBeLessThanOrEqual(0);
    await app.shot(phone, 'rp7-absent-phone');
  });
});
