import { MODULE_KEYS, rolePermissions, todayIn, type PayrollRunDetail } from '@wfp/shared';
import fs from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from '../tests/helpers';
import { startApp } from './browser';

// Home for Management, read only: today at the sites without the lines to act on, then finalized payroll per site over the last six
// months, which opens Reports → Site Comparison (by project, Excel). On a computer and a phone.
const PW = 'Mg#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let boss: Page, phone: Page;
let tenantId = '';
const today = todayIn('Asia/Karachi');
const last = (() => { const [y, m] = today.split('-').map(Number) as [number, number]; const d = new Date(Date.UTC(y, m - 2, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 }; })();
const lastMonth = `${last.y}-${String(last.m).padStart(2, '0')}`;
const lastLabel = new Date(`${lastMonth}-01T00:00:00Z`).toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const gross: Record<string, number> = {};

beforeAll(async () => {
  const { company } = await makeCompany('T_E2MG', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Canal Housing', statusId } })).id;
  const canal = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road Site' } })).id;
  const ring = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Ring Road Site' } })).id;
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } });
  const P = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'P' } })).id;
  const end = new Date(Date.UTC(last.y, last.m, 0)).getUTCDate();
  for (const [number, name, siteId, pay] of [['L-0001', 'Aslam Pervez', canal, 1500], ['L-0002', 'Javed Iqbal', ring, 1300]] as const) {
    const id = (await admin.employee.create({ data: {
      tenantId, number, category: 'labor', name, designationId: mason.id, joiningDate: new Date('2025-01-01'),
      assignments: { create: [{ siteId, fromDate: new Date('2025-01-01') }] }, pay: { create: [{ fromDate: new Date('2025-01-01'), amount: pay, setBy: 'Test' }] },
    } })).id;
    for (let d = 16; d <= end; d += 1) {
      const date = `${lastMonth}-${String(d).padStart(2, '0')}`, day0 = new Date(`${date}T00:00:00Z`), at = new Date(`${date}T13:00:00Z`);
      if (day0.getUTCDay() === 0) continue;
      const where = { tenantId_siteId_date_category: { tenantId, siteId, date: day0, category: 'labor' as const } };
      const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId, date: day0, category: 'labor', status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
      await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId: id, statusId: P, hours: 8 } });
    }
  }
  await makeUser('t_e2mg_hr', PW, 'company_owner', tenantId);
  const u = await makeUser('t_e2mg_boss', PW, 'user', tenantId);
  for (const siteId of [canal, ring]) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions: rolePermissions('management', MODULE_KEYS) } });
  // HR makes and finalizes the second half of last month at each site.
  const api = createApp(), auth = await signIn(api, 't_e2mg_hr', PW);
  for (const [key, siteId] of [['canal', canal], ['ring', ring]] as const) {
    const run = (await request(api).post('/api/v1/payroll/runs').set('Authorization', auth).send({ category: 'labor', date: `${lastMonth}-20`, scope: 'site', siteId })).body.data as PayrollRunDetail;
    for (const step of ['submit', 'approve', 'finalize']) expect((await request(api).post(`/api/v1/payroll/runs/${run.id}/${step}`).set('Authorization', auth)).status).toBe(200);
    gross[key] = Number((await request(api).get(`/api/v1/payroll/runs/${run.id}`).set('Authorization', auth)).body.data.gross);
  }
  app = await startApp();
  boss = await app.signIn('t_e2mg_boss', PW);
  phone = await app.signIn('t_e2mg_boss', PW, { width: 390, height: 800 });
}, 120_000);
afterAll(async () => { await app?.stop(); await dropCompany('T_E2MG'); await admin.$disconnect(); });

describe('the management dashboard', () => {
  it('reads today at the sites and six months of payroll by site, and changes nothing', async () => {
    await boss.getByRole('heading', { name: 'Today at your sites' }).waitFor();
    await boss.getByRole('heading', { name: /Cost of the day/ }).waitFor();
    expect(await boss.getByText('Nothing waits for a decision.').count()).toBe(0);
    const months = boss.getByRole('region', { name: 'Payroll by site' });
    await months.getByRole('columnheader', { name: lastLabel }).waitFor();
    await months.getByRole('row', { name: /Canal Road Site/ }).getByText(money(gross.canal!)).first().waitFor();
    await months.getByRole('row', { name: /^Total/ }).getByText(money(gross.canal! + gross.ring!)).first().waitFor();
    expect(await boss.locator('a.board').count()).toBe(0);
    expect(await wide(boss)).toBeLessThanOrEqual(0);
    await app.shot(boss, 'mg1-management-home');
    await months.getByRole('link', { name: 'Site Comparison' }).click();
    await boss.getByRole('heading', { name: 'Site Comparison' }).waitFor();
    await boss.getByText('From finalized payroll.').waitFor();
    await boss.getByRole('radio', { name: 'Projects' }).click();
    await boss.getByRole('row', { name: /Canal Housing/ }).getByText(money(gross.canal! + gross.ring!)).first().waitFor();
    await app.shot(boss, 'mg2-site-comparison');
    const [file] = await Promise.all([boss.waitForEvent('download'), boss.getByRole('button', { name: 'Excel', exact: true }).click()]);
    expect(file.suggestedFilename()).toMatch(/^Site Comparison/);
    const text = fs.readFileSync(await file.path(), 'utf8');
    for (const t of ['Month', 'Ring Road Site', lastLabel]) expect(text).toContain(t);
  });

  it('on a phone the months read as cards', async () => {
    await phone.getByRole('region', { name: 'Payroll by site' }).getByRole('row', { name: /Canal Road Site/ }).waitFor();
    expect(await wide(phone)).toBeLessThanOrEqual(0);
    await phone.getByRole('region', { name: 'Payroll by site' }).scrollIntoViewIfNeeded();
    await app.shot(phone, 'mg3-management-phone');
  });
});
