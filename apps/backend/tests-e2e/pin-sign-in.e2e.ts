import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// PIN sign-in for timekeepers: the Super Administrator switches the rule on and gives a PIN on Users; the timekeeper signs in on a phone.
const PW = 'Pn#12345';
let app: Awaited<ReturnType<typeof startApp>>;

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2EPIN', MODULE_KEYS);
  await admin.$transaction((tx) => provisionCompany(tx, company.id));
  await makeUser('t_e2epin_boss', PW, 'company_owner', company.id);
  const keeper = await makeUser('t_e2epin_keeper', PW, 'user', company.id);
  await admin.user.update({ where: { id: keeper.id }, data: { name: 'Test Pin Keeper' } });
  await admin.userSite.create({ data: { tenantId: company.id, userId: keeper.id, siteId: site.id, permissions: rolePermissions('timekeeper', MODULE_KEYS) } });
  app = await startApp();
});
afterAll(async () => {
  await app?.stop();
  await dropCompany('T_E2EPIN');
  await admin.$disconnect();
});

describe('PIN sign-in, in a browser', () => {
  it('the Super Administrator switches it on and gives a timekeeper a PIN', async () => {
    const boss = await app.signIn('t_e2epin_boss', PW);
    await boss.goto(`${app.url}/company`);
    await boss.getByLabel('How do timekeepers sign in?').selectOption('pin');
    await boss.getByRole('button', { name: 'Save changes' }).click();
    await boss.getByText(/Saved/).first().waitFor();

    await boss.goto(`${app.url}/users`);
    await boss.getByRole('cell', { name: /Test Pin Keeper/ }).first().click();
    const d = boss.getByRole('dialog');
    await d.getByRole('heading', { name: 'PIN sign-in' }).waitFor();
    await d.getByLabel(/^Mobile number/).fill('0300 5554443');
    await d.getByLabel(/^PIN/).fill('123456');
    await d.getByRole('button', { name: 'Set PIN' }).click();
    await d.getByText(/not a run like 123456/).first().waitFor();
    await d.getByLabel(/^PIN/).fill('482916');
    await d.getByRole('button', { name: 'Set PIN' }).click();
    await d.getByRole('button', { name: 'Take PIN away' }).waitFor();
    await app.shot(boss, 'p1-users-pin');
    expect((await admin.user.findFirstOrThrow({ where: { loginId: 't_e2epin_keeper' } })).mobile).toBe('03005554443');
    await boss.context().close();
  });

  it('the timekeeper signs in on a phone with the mobile number and PIN; the phone remembers the way', async () => {
    const phone = await app.open({ width: 390, height: 800 });
    await phone.getByRole('button', { name: 'Sign in with mobile number and PIN' }).click();
    await phone.getByLabel('Mobile number').fill('+92 300 5554443');
    await phone.getByLabel(/PIN/).fill('000999');
    await phone.getByRole('button', { name: 'Sign in', exact: true }).click();
    await phone.getByText('Mobile number or PIN is wrong.').waitFor();
    await phone.getByLabel(/PIN/).fill('482916');
    await app.shot(phone, 'p2-pin-sign-in-phone');
    await phone.getByRole('button', { name: 'Sign in', exact: true }).click();
    await phone.getByRole('navigation').first().waitFor({ state: 'attached' });
    await phone.goto(app.url.replace(/\/$/, '') + '/');
    expect(await phone.evaluate(() => localStorage.getItem('wfp.signin.way'))).toBe('pin');
    await phone.context().close();
  });
});
