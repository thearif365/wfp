import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// A timekeeper picks Urdu once, on the phone: the menu, the register, the history, corrections, pending days and the sign-in page follow,
// right to left. Office screens stay in English.
const PW = 'Ur#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let keeper: Page;

beforeAll(async () => {
  const { company } = await makeCompany('T_E2UR', MODULE_KEYS);
  const tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  await admin.rule.create({ data: { tenantId, key: 'week.holidays', value: { days: [] }, before: { days: [0] }, fromDate: new Date('2020-01-01'), status: 'active', reason: 'Test', createdBy: 'Test', createdById: tenantId } });
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'RAVI', name: 'Ravi Bridge', statusId: status.id } });
  const site = (await admin.site.create({ data: { tenantId, code: 'S01', name: 'Ravi Bridge Site', projectId: p.id } })).id;
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  for (const [i, name] of ['Imran Shah', 'Kashif Mehmood'].entries()) {
    await admin.employee.create({ data: {
      tenantId, number: `L-000${i + 1}`, category: 'labor', name, designationId: mason.id, joiningDate: new Date('2026-01-01'),
      assignments: { create: [{ siteId: site, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: 1500, setBy: 'Test' }] },
    } });
  }
  const u = await makeUser('t_e2ur_keeper', PW, 'user', tenantId);
  await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: site, permissions: rolePermissions('timekeeper', MODULE_KEYS) } });
  app = await startApp();
  keeper = await app.signIn('t_e2ur_keeper', PW, { width: 390, height: 800 });
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2UR'); await admin.$disconnect(); });

const menu = () => keeper.getByRole('navigation').first();
const openUserMenu = async () => { await keeper.getByRole('button', { name: /Open menu|مینو کھولیں/ }).click(); await keeper.locator('.sidebar .user-button').click(); };

describe('Urdu on the timekeeper\'s phone', () => {
  it('picked once in the user menu: the menu and the register turn Urdu, right to left', async () => {
    await openUserMenu();
    await keeper.getByRole('radio', { name: 'اردو' }).first().click();
    await expect.poll(() => menu().getAttribute('dir')).toBe('rtl');
    await menu().getByText('روزانہ حاضری').waitFor();
    await menu().getByText('حاضری کا ریکارڈ').waitFor();
    expect(await menu().getByText('Daily Attendance').count()).toBe(0);
    await keeper.locator('.sidebar .popover').getByText('لاگ آؤٹ').waitFor();
    await app.shot(keeper, 'ur1-phone-menu');

    await keeper.goto(`${app.url}/attendance/daily`);
    await keeper.getByRole('heading', { name: 'روزانہ حاضری' }).waitFor();
    expect(await keeper.locator('.register-page').getAttribute('dir')).toBe('rtl');
    await keeper.getByRole('button', { name: 'سب حاضر' }).click();
    await keeper.getByRole('button', { name: 'جمع کرائیں', exact: true }).click();
    await keeper.getByRole('alertdialog').or(keeper.getByRole('dialog')).getByRole('button', { name: 'جمع کرائیں' }).click();
    await keeper.getByText('حاضری جمع ہو گئی۔').waitFor();
    await app.shot(keeper, 'ur2-phone-register');
  });

  it('history, by day and by month, in Urdu', async () => {
    await keeper.goto(`${app.url}/attendance/history`);
    await keeper.getByRole('heading', { name: 'حاضری کا ریکارڈ' }).waitFor();
    await keeper.getByText('2 حاضر').waitFor();
    await keeper.locator('.badge').getByText(/^(جمع شدہ|بند)$/).first().waitFor();
    expect(await keeper.locator('.report-page').getAttribute('dir')).toBe('rtl');
    await keeper.getByPlaceholder('اس فہرست میں تلاش کریں').waitFor();
    await keeper.getByRole('button', { name: 'پرنٹ' }).waitFor();
    await app.shot(keeper, 'ur3-phone-history');

    await keeper.getByRole('radio', { name: 'مہینہ' }).click();
    await keeper.getByText('Imran Shah').waitFor();
    await keeper.getByText(/(جنوری|فروری|مارچ|اپریل|مئی|جون|جولائی|اگست|ستمبر|اکتوبر|نومبر|دسمبر) \d{4}/).first().waitFor();
    await app.shot(keeper, 'ur4-phone-month');
  });

  it('corrections and pending days in Urdu', async () => {
    await keeper.goto(`${app.url}/attendance/corrections`);
    await keeper.getByRole('heading', { name: 'درستگیاں' }).waitFor();
    await keeper.getByText('ابھی کوئی درستگی نہیں۔').waitFor();
    await keeper.goto(`${app.url}/attendance/pending`);
    await keeper.getByRole('heading', { name: 'باقی حاضری' }).waitFor();
    await app.shot(keeper, 'ur5-phone-pending');
  });

  it('the sign-in page keeps Urdu after signing out, and can switch back', async () => {
    await openUserMenu();
    await keeper.locator('.sidebar .popover').getByText('لاگ آؤٹ').click();
    await keeper.getByRole('button', { name: 'لاگ اِن کریں', exact: true }).waitFor();
    await keeper.getByPlaceholder('یوزر آئی ڈی').waitFor();
    await app.shot(keeper, 'ur6-phone-sign-in');
    await keeper.getByRole('radio', { name: 'English' }).click();
    await keeper.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    expect(app.problems).toEqual([]);
  });
});
