import { MODULE_KEYS } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { codeAt, decrypt, stepOf } from '../src/services/phone-code';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// The phone code, clicked through: switched on in My profile, used at sign-in, required by the company, switched off for a lost phone.
const PW = 'Ee#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let boss: Page;
/** What the person's phone shows now (codes already used are forgotten, so the test need not wait for the next one). */
async function phone(loginId: string, pending = false) {
  const u = await admin.user.update({ where: { loginId }, data: { totpLastStep: 0 } });
  return codeAt(decrypt((pending ? u.totpPending : u.totpSecret)!, u.id)!, stepOf(Date.now()));
}
async function startSignIn(page: Page, loginId: string) {
  await page.getByPlaceholder('User ID').fill(loginId);
  await page.getByPlaceholder('Password').fill(PW);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

beforeAll(async () => {
  const { company } = await makeCompany('T_E2EP', MODULE_KEYS);
  await admin.$transaction((tx) => provisionCompany(tx, company.id));
  await makeUser('t_e2ep_boss', PW, 'company_owner', company.id);
  await makeUser('t_e2ep_ali', PW, 'user', company.id);
  app = await startApp();
  boss = await app.signIn('t_e2ep_boss', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2EP'); await admin.$disconnect(); });

describe('phone code in a browser', () => {
  it('is switched on in My profile', async () => {
    await boss.goto(`${app.url}/profile`);
    await boss.getByRole('button', { name: 'Switch on', exact: true }).click();
    await boss.getByLabel('Your password').fill(PW);
    await boss.getByRole('button', { name: 'Set up the phone code' }).click();
    await boss.getByRole('img', { name: /QR code/ }).scrollIntoViewIfNeeded();
    await app.shot(boss, 'p1-scan');
    await boss.getByLabel('Code from your phone').fill(await phone('t_e2ep_boss', true));
    await boss.getByRole('button', { name: 'Switch on', exact: true }).click();
    await boss.getByRole('button', { name: 'I have saved them' }).scrollIntoViewIfNeeded();
    await app.shot(boss, 'p2-recovery-codes');
    await boss.getByRole('button', { name: 'I have saved them' }).click();
    await boss.getByText('8 recovery codes left').waitFor();
    await app.shot(boss, 'p3-on');
  });

  it('is asked for at sign-in', async () => {
    const page = await (await boss.context().browser()!.newContext({ viewport: { width: 390, height: 800 } })).newPage();
    await page.goto(app.url);
    await startSignIn(page, 't_e2ep_boss');
    await page.getByLabel('Code from your phone').waitFor();
    await app.shot(page, 'p4-sign-in-phone');
    await page.getByLabel('Code from your phone').fill(await phone('t_e2ep_boss'));
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('navigation').first().waitFor({ state: 'attached' });
    await page.context().close();
  });

  it('can be required for everyone: the set-up screen comes first, then the program', async () => {
    const ali = await app.signIn('t_e2ep_ali', PW);
    await boss.goto(`${app.url}/company`);
    await boss.getByLabel('Phone code at sign-in').selectOption({ label: 'Required for everyone' });
    await boss.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(async () => (await admin.companySetting.findFirst({ where: { key: 'phoneCode', company: { code: 'T_E2EP' } } }))?.value).toBe('everyone');
    await app.shot(boss, 'p5-setting');
    await ali.reload();
    await ali.getByRole('heading', { name: 'Set up your phone code' }).waitFor();
    await ali.getByLabel('Your password').fill(PW);
    await ali.getByRole('button', { name: 'Set up the phone code' }).click();
    await ali.getByRole('img', { name: /QR code/ }).waitFor();
    await app.shot(ali, 'p6-required');
    await ali.getByLabel('Code from your phone').fill(await phone('t_e2ep_ali', true));
    await ali.getByRole('button', { name: 'Switch on', exact: true }).click();
    await ali.getByRole('button', { name: 'I have saved them' }).click();
    await ali.getByRole('navigation').first().waitFor({ state: 'attached' });
  });

  it('the Super Administrator switches it off for a lost phone', async () => {
    await boss.goto(`${app.url}/users`);
    await boss.getByRole('cell', { name: /t_e2ep_ali/ }).click();
    await app.shot(boss, 'p7-user');
    await boss.getByRole('button', { name: 'Switch off their phone code' }).click();
    await boss.getByRole('alertdialog').getByRole('button', { name: 'Switch off', exact: true }).click();
    await boss.getByRole('dialog').waitFor({ state: 'detached' });
    expect((await admin.user.findUniqueOrThrow({ where: { loginId: 't_e2ep_ali' } })).totpEnabledAt).toBeNull();
    expect(app.problems).toEqual([]);
  });
});
