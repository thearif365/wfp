import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// Answers given while the program was built, switched to their other option in a browser: the dashboard on its own page,
// every screen in English, nobody may switch notifications off. Then back on Company → Business rules.
const PW = 'Ar#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let tenantId = '';

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2AR', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  for (const [key, value] of [['dashboardPlace', 'page'], ['urduScreens', 'english'], ['notifyOptOut', 'no']]) {
    await admin.companySetting.create({ data: { tenantId, key: key!, value: value! } });
  }
  const hr = await makeUser('t_e2ar_hr', PW, 'user', tenantId);
  await admin.userSite.create({ data: { tenantId, userId: hr.id, siteId: site.id, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  const keeper = await makeUser('t_e2ar_keeper', PW, 'user', tenantId);
  await admin.userSite.create({ data: { tenantId, userId: keeper.id, siteId: site.id, permissions: rolePermissions('timekeeper', MODULE_KEYS) } });
  await makeUser('t_e2ar_boss', PW, 'company_owner', tenantId);
  app = await startApp();
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2AR'); await admin.$disconnect(); });

describe('answers as business rules, in a browser', () => {
  it('HR finds the dashboard in the menu, not on Home, and cannot switch notifications off', async () => {
    const hr = await app.signIn('t_e2ar_hr', PW);
    await hr.getByRole('heading', { name: /Hello/ }).waitFor();
    expect(await hr.getByRole('heading', { name: 'Today at your sites' }).count()).toBe(0);
    await hr.getByRole('navigation').first().getByRole('link', { name: 'Dashboard' }).click();
    await hr.waitForURL(`${app.url}/dashboard`);
    await hr.getByRole('heading', { name: 'Today at your sites' }).waitFor();
    await app.shot(hr, 'ar1-dashboard-page');
    await hr.goto(`${app.url}/profile`);
    await hr.getByText('Change password').first().waitFor();
    expect(await hr.getByText('What the bell at the top tells you', { exact: false }).count()).toBe(0);
  });

  it('a timekeeper on a phone has no language to pick where the company keeps English', async () => {
    const keeper = await app.signIn('t_e2ar_keeper', PW, { width: 390, height: 800 });
    await keeper.goto(`${app.url}/attendance/daily`);
    await keeper.getByRole('heading', { name: 'Daily Attendance' }).waitFor();
    expect(await keeper.getByRole('radio', { name: 'اردو' }).count()).toBe(0);
    await app.shot(keeper, 'ar2-english-only');
  });

  it('the Super Administrator sees each answer under Business rules and can change it', async () => {
    const boss = await app.signIn('t_e2ar_boss', PW);
    await boss.goto(`${app.url}/company#rules`);
    for (const label of ['Where are the HR and management dashboards?', 'May timekeepers read their screens in Urdu?', 'Which language are the wage slips of workers printed in?',
      'Which language are the payslips of staff printed in?', 'How is paying people recorded, once a payroll is finalized?', 'May timekeepers enter attendance where there is no internet?',
      'May each person switch off kinds of notifications on their profile?']) {
      await boss.getByLabel(label).waitFor();
    }
    await boss.getByLabel('Where are the HR and management dashboards?').selectOption('home');
    await boss.getByRole('button', { name: 'Save changes' }).click();
    await boss.getByText(/Saved/).first().waitFor();
    await app.shot(boss, 'ar3-business-rules');
    expect((await admin.companySetting.findFirst({ where: { tenantId, key: 'dashboardPlace' } }))?.value).toBe('home');
    expect(app.problems).toEqual([]);
  });
});
