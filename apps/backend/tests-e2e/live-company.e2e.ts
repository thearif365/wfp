import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MODULE_KEYS } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// A live company kept apart from the demo: the demo strip, the Demo badge and switch, and "Getting ready" on Home.
process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-e2e-')); // never the owner's own backup folder
const PW = 'Lc#12345';
let app: Awaited<ReturnType<typeof startApp>>;

beforeAll(async () => {
  for (const code of ['T_E2EL', 'T_E2ED']) {
    const { company, site } = await makeCompany(code, MODULE_KEYS);
    await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
    await admin.$transaction((tx) => provisionCompany(tx, company.id));
  }
  const demo = await admin.company.update({ where: { code: 'T_E2ED' }, data: { isDemo: true, name: 'Test Demo Builders' } });
  const live = await admin.company.update({ where: { code: 'T_E2EL' }, data: { name: 'Test Live Builders' } });
  await makeUser('t_e2el_boss', PW, 'company_owner', live.id);
  await makeUser('t_e2el_demo', PW, 'company_owner', demo.id);
  await makeUser('t_e2el_platform', PW, 'platform_owner');
  app = await startApp();
});
afterAll(async () => {
  await app?.stop();
  await dropCompany('T_E2EL');
  await dropCompany('T_E2ED');
  await admin.user.deleteMany({ where: { loginId: 't_e2el_platform' } });
  await admin.$disconnect();
  fs.rmSync(process.env.BACKUP_DIR!, { recursive: true, force: true });
});

describe('a live company apart from the demo, in a browser', () => {
  it('a new live company: no strip, and Home lists what is still to do; a line ticks itself', async () => {
    const boss = await app.signIn('t_e2el_boss', PW);
    await boss.getByRole('heading', { name: 'Getting ready' }).waitFor();
    expect(await boss.locator('.demo-strip').count()).toBe(0);
    await boss.getByText(`0 of 8 done`).waitFor();
    await app.shot(boss, 'l1-getting-ready');

    // Company profile: address and phone, saved on the Company page.
    await boss.getByRole('link', { name: 'Company profile' }).click();
    await boss.waitForURL(`${app.url}/company`);
    await boss.getByLabel('Address', { exact: true }).fill('Mall Road, Lahore');
    await boss.getByLabel('Phone', { exact: true }).fill('042-0000000');
    await boss.getByRole('button', { name: 'Save changes' }).click();
    await boss.getByText(/Saved/).first().waitFor();
    await boss.goto(app.url);
    await boss.getByText('1 of 8 done').waitFor();
    expect(await boss.getByRole('link', { name: 'Company profile' }).evaluate((a) => a.closest('li')!.className)).toBe('done');

    // Hide: gone from Home, and back with the switch on the Company page.
    await boss.getByRole('button', { name: 'Hide this list' }).click();
    await boss.getByRole('heading', { name: 'Getting ready' }).waitFor({ state: 'detached' });
    await boss.reload();
    await boss.getByRole('heading', { name: /Hello/ }).waitFor();
    expect(await boss.getByRole('heading', { name: 'Getting ready' }).count()).toBe(0);
    await boss.goto(`${app.url}/company`);
    await boss.getByLabel('Show "Getting ready" on Home').check();
    await boss.getByRole('button', { name: 'Save changes' }).click();
    await boss.getByText(/Saved/).first().waitFor();
    await boss.goto(app.url);
    await boss.getByRole('heading', { name: 'Getting ready' }).waitFor();
    await boss.context().close();
  });

  it('a demo company says so on every page, on a computer and a phone', async () => {
    const boss = await app.signIn('t_e2el_demo', PW);
    await boss.locator('.demo-strip').getByText(/Demo company: made-up people/).waitFor();
    await boss.goto(`${app.url}/employees/labor`);
    await boss.locator('.demo-strip').waitFor();
    await app.shot(boss, 'l2-demo-strip');
    await boss.context().close();
    const phone = await app.signIn('t_e2el_demo', PW, { width: 390, height: 800 });
    await phone.locator('.demo-strip').waitFor();
    const box = await phone.locator('.demo-strip').boundingBox();
    expect(box!.width).toBeLessThanOrEqual(390);
    await phone.getByRole('heading', { name: /Hello/ }).waitFor();
    expect(await phone.getByRole('heading', { name: 'Getting ready' }).count()).toBe(0);
    await app.shot(phone, 'l3-demo-strip-phone');
    await phone.context().close();
  });

  it('the platform owner sees which company is a demo and can switch it', async () => {
    const page = await app.signIn('t_e2el_platform', PW);
    await page.goto(`${app.url}/platform/companies`);
    const demoRow = page.getByRole('row', { name: /Test Demo Builders/ });
    await demoRow.getByText('Demo', { exact: true }).waitFor();
    expect(await page.getByRole('row', { name: /Test Live Builders/ }).getByText('Demo', { exact: true }).count()).toBe(0);
    await page.getByRole('cell', { name: /Test Live Builders/ }).first().click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Kind').selectOption('demo');
    await app.shot(page, 'l4-company-kind');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await page.getByRole('row', { name: /Test Live Builders/ }).getByText('Demo', { exact: true }).waitFor();
    expect((await admin.company.findUniqueOrThrow({ where: { code: 'T_E2EL' } })).isDemo).toBe(true);
    await page.context().close();
  });
});
