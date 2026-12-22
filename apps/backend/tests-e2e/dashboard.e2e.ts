import { MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// Home for HR: today's figures, what waits, the cost estimate and a row per site that opens its attendance. On a computer and a phone.
const PW = 'Hd#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page, phone: Page;
let tenantId = '';
const today = todayIn('Asia/Karachi');
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

beforeAll(async () => {
  const { company } = await makeCompany('T_E2HD', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Canal Housing', statusId } })).id;
  const canal = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road Site' } })).id;
  const ring = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Ring Road Site' } })).id;
  await admin.sitePerson.create({ data: { tenantId, siteId: canal, role: 'timekeeper', name: 'Karim Baig', fromDate: new Date('2026-01-01') } });
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } });
  const S = Object.fromEntries((await admin.attendanceStatus.findMany({ where: { tenantId } })).map((s) => [s.code, s.id]));
  const day0 = new Date(`${today}T00:00:00Z`), at = new Date();
  const people = [['L-0001', 'Aslam Pervez', canal, 1500, 'P'], ['L-0002', 'Bashir Khan', canal, 1200, 'A'], ['L-0003', 'Javed Iqbal', ring, 1300, null]] as const;
  let bashir = '';
  for (const [number, name, siteId, pay, code] of people) {
    const id = (await admin.employee.create({ data: {
      tenantId, number, category: 'labor', name, designationId: mason.id, joiningDate: new Date('2026-01-01'),
      assignments: { create: [{ siteId, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: pay, setBy: 'Test' }] },
    } })).id;
    if (number === 'L-0002') bashir = id;
    if (!code) continue;
    const where = { tenantId_siteId_date_category: { tenantId, siteId, date: day0, category: 'labor' as const } };
    const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId, date: day0, category: 'labor', status: 'submitted', submittedBy: 'Karim Baig', submittedAt: at, lockedAt: at } });
    await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId: id, statusId: S[code]!, hours: code === 'P' ? 8 : 0 } });
  }
  const u = await makeUser('t_e2hd_hr', PW, 'user', tenantId);
  for (const siteId of [canal, ring]) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  await admin.attendanceCorrection.create({ data: { tenantId, siteId: canal, employeeId: bashir, date: day0, category: 'labor', oldStatusId: S.A, newStatusId: S.P!, newHours: 8, reason: 'Came late', status: 'pending', requestedBy: 'Karim Baig', requestedById: u.id } });
  app = await startApp();
  hr = await app.signIn('t_e2hd_hr', PW);
  phone = await app.signIn('t_e2hd_hr', PW, { width: 390, height: 800 });
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2HD'); await admin.$disconnect(); });

describe('the HR dashboard on Home', () => {
  it('shows today at the sites, what waits, the estimate, and opens a site\'s attendance', async () => {
    await hr.getByRole('heading', { name: 'Today at your sites' }).waitFor();
    const sums = hr.locator('.hr-board > dl.month-sums');
    await sums.getByText('Present').waitFor();
    expect(await sums.locator('div', { hasText: 'Labor' }).first().locator('dd').textContent()).toBe('3');
    await hr.getByRole('link', { name: /1 correction waits/ }).waitFor();
    await hr.getByRole('heading', { name: /Cost of the day/ }).waitFor();
    // Aslam present at 1,500: the estimate of the day.
    await hr.locator('.board-panels').getByText('1,500.00').first().waitFor();
    const canal = hr.getByRole('row', { name: /Canal Road Site/ });
    await canal.getByText('Karim Baig').waitFor();
    await canal.getByText('Labor: Sent').waitFor();
    await canal.getByText('1 correction').waitFor();
    await hr.getByRole('row', { name: /Ring Road Site/ }).getByText('No timekeeper').waitFor();
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'hd1-hr-dashboard');
    await canal.getByRole('link', { name: 'Canal Road Site' }).click();
    await hr.waitForURL(/\/attendance\/daily\?site=/);
    await hr.getByRole('listitem', { name: 'Aslam Pervez', exact: true }).waitFor();
  });

  it('on a phone the sites read as cards', async () => {
    await phone.getByRole('heading', { name: 'Today at your sites' }).waitFor();
    await phone.getByRole('row', { name: /Canal Road Site/ }).getByText('Labor: Sent').waitFor();
    expect(await wide(phone)).toBeLessThanOrEqual(0);
    await app.shot(phone, 'hd2-hr-dashboard-phone');
  });

  it('reads in Classic and in a dark theme', async () => {
    await hr.goto(app.url);
    await hr.getByRole('heading', { name: 'Today at your sites' }).waitFor();
    await hr.getByRole('row', { name: /Canal Road Site/ }).getByText('Labor: Sent').waitFor();
    await hr.evaluate(() => { document.documentElement.dataset.view = 'classic'; });
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'hd3-hr-dashboard-classic');
    await admin.user.update({ where: { loginId: 't_e2hd_hr' }, data: { themeKey: 'dark' } });
    await hr.reload();
    await hr.locator('html[data-theme="dark"]').waitFor({ state: 'attached' });
    await hr.getByRole('row', { name: /Canal Road Site/ }).getByText('Labor: Sent').waitFor();
    await app.shot(hr, 'hd4-hr-dashboard-dark');
  });
});
