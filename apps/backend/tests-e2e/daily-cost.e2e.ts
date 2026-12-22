import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// Reports → Daily Cost as management reads it: labelled an estimate, the figures, by site and by day, Excel. On a computer and a phone.
const PW = 'Dc#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let boss: Page, phone: Page;
let tenantId = '';

beforeAll(async () => {
  const { company } = await makeCompany('T_E2DC', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const office = await admin.site.findFirstOrThrow({ where: { tenantId, kind: 'head_office' } });
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } });
  const P = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'P' } })).id;
  const people = [['L-0001', 'Aslam Pervez', 'labor', 1500], ['L-0002', 'Bashir Khan', 'labor', 1200], ['S-0001', 'Nadia Rashid', 'staff', 60000]] as const;
  for (const [number, name, category, pay] of people) {
    const id = (await admin.employee.create({ data: {
      tenantId, number, category, name, designationId: mason.id, joiningDate: new Date('2026-01-01'),
      assignments: { create: [{ siteId: office.id, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: pay, setBy: 'Test' }] },
    } })).id;
    for (const date of ['2026-03-02', '2026-03-03']) {
      const at = new Date(`${date}T13:00:00Z`), day0 = new Date(`${date}T00:00:00Z`);
      const where = { tenantId_siteId_date_category: { tenantId, siteId: office.id, date: day0, category } };
      const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId: office.id, date: day0, category, status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
      // Aslam works 2 hours overtime on 2 March, approved.
      const ot = number === 'L-0001' && date === '2026-03-02' ? 2 : 0;
      await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId: id, statusId: P, hours: 8, overtime: ot, overtimeStatus: ot ? 'approved' : 'none' } });
    }
  }
  const u = await makeUser('t_e2dc_boss', PW, 'user', tenantId);
  await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: office.id, permissions: rolePermissions('management', MODULE_KEYS) } });
  app = await startApp();
  boss = await app.signIn('t_e2dc_boss', PW);
  phone = await app.signIn('t_e2dc_boss', PW, { width: 390, height: 800 });
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2DC'); await admin.$disconnect(); });

describe('daily cost', () => {
  it('shows the estimate for the dates: labor pay, overtime and staff salary ÷ 30, by site and by day, and Excel', async () => {
    await boss.goto(`${app.url}/reports/daily-cost?from=2026-03-02&to=2026-03-03`);
    await boss.getByRole('heading', { name: 'Daily Cost' }).waitFor();
    await boss.getByText('An estimate.').waitFor();
    // Labor 2 × (1,500 + 1,200) = 5,400; overtime 2 × 281.25 = 562.50; staff 2 × 2,000 = 4,000; together 9,962.50.
    const sums = boss.locator('dl.month-sums');
    await sums.getByText('9,962.50').waitFor();
    for (const t of ['5,400.00', '562.50', '4,000.00']) await sums.getByText(t).waitFor();
    await boss.getByRole('row', { name: /^Total, an estimate/ }).getByText('9,962.50').waitFor();
    await app.shot(boss, 'dc1-daily-cost-by-site');
    await boss.getByRole('radio', { name: 'By day' }).click();
    await boss.getByRole('row', { name: /^02\/03\/2026/ }).getByText('5,262.50').waitFor();
    const [file] = await Promise.all([boss.waitForEvent('download'), boss.getByRole('button', { name: 'Excel', exact: true }).click()]);
    expect(file.suggestedFilename()).toMatch(/^Daily Cost - 02-03-2026 to 03-03-2026/);
    const text = fs.readFileSync(await file.path(), 'utf8');
    for (const t of ['Total, an estimate', 'Overtime hours', 'Labor', 'Staff']) expect(text).toContain(t);
    await app.shot(boss, 'dc2-daily-cost-by-day');
  });

  it('on a phone the sites read as cards', async () => {
    await phone.goto(`${app.url}/reports/daily-cost?from=2026-03-02&to=2026-03-03`);
    await phone.getByText('An estimate.').waitFor();
    await phone.locator('dl.month-sums').getByText('9,962.50').waitFor();
    await app.shot(phone, 'dc3-daily-cost-phone');
  });
});
