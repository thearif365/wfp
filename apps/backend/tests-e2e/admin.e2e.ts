import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MODULE_KEYS } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// Users, rights, backups and the platform owner's separate log, clicked through.
process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-e2e-')); // never the owner's own backup folder
const PW = 'Ee#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let boss: Page;
let keeper: Page;
const openUser = async (name: RegExp) => { await boss.goto(`${app.url}/users`); await boss.getByRole('cell', { name }).first().click(); return boss.getByRole('dialog'); };
const save = async () => { await boss.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click(); await boss.getByRole('dialog').waitFor({ state: 'detached' }); };

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2EA', MODULE_KEYS);
  await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
  await admin.$transaction((tx) => provisionCompany(tx, company.id));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId: company.id, kind: 'project_status', code: 'ACTIVE' } });
  const project = await admin.project.create({ data: { tenantId: company.id, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id } });
  for (const n of [1, 2]) await admin.site.create({ data: { tenantId: company.id, projectId: project.id, code: `S0${n}`, name: `Block ${n}` } });
  await makeUser('t_e2ea_boss', PW, 'company_owner', company.id);
  await makeUser('t_e2ea_platform', PW, 'platform_owner');
  app = await startApp();
  boss = await app.signIn('t_e2ea_boss', PW);
});
afterAll(async () => {
  await app?.stop();
  await dropCompany('T_E2EA');
  await admin.user.deleteMany({ where: { loginId: 't_e2ea_platform' } });
  await admin.$disconnect();
  fs.rmSync(process.env.BACKUP_DIR!, { recursive: true, force: true });
});

describe('users, rights and backups in a browser', () => {
  it('the group logo at the foot of the sign-in page is picked and removed in Platform settings', async () => {
    const key = 'brandGroupLogo';
    const before = await admin.platformSetting.findUnique({ where: { key } });
    try {
      const page = await app.signIn('t_e2ea_platform', PW);
      await page.goto(`${app.url}/platform/settings`);
      await page.getByLabel('Pick the group logo').setInputFiles(path.resolve(__dirname, '../assets/group-logo.png'));
      await page.getByRole('img', { name: 'Group logo' }).waitFor();
      const visitor = await page.context().browser()!.newPage({ viewport: { width: 1280, height: 850 } });
      await visitor.goto(app.url);
      await visitor.getByText('Part of').waitFor();
      await visitor.getByRole('img', { name: 'Group logo' }).waitFor();
      await app.shot(visitor, 'a0-sign-in');
      await page.getByRole('button', { name: 'Remove the group logo' }).click();
      await page.getByRole('button', { name: 'Remove the group logo' }).waitFor({ state: 'detached' });
      await visitor.reload();
      await visitor.getByPlaceholder('User ID').waitFor();
      expect(await visitor.getByText('Part of').count()).toBe(0);
      await visitor.close();
      await page.context().close();
    } finally {
      await admin.platformSetting.deleteMany({ where: { key } });
      if (before) await admin.platformSetting.create({ data: { key, value: before.value ?? '' } });
    }
  });

  it('a new timekeeper for one site signs in and sees only that site', async () => {
    await boss.goto(`${app.url}/users`);
    await boss.getByRole('button', { name: 'Add user', exact: true }).click();
    const d = boss.getByRole('dialog');
    await d.getByLabel('Name', { exact: true }).fill('Testkeeper Ali');
    await d.getByLabel('User ID').fill('t_e2ea_keeper');
    await d.getByLabel('Password').fill(PW);
    await d.getByLabel('Start from a role').selectOption({ label: 'Timekeeper' });
    await d.getByLabel('Same for all sites').click();
    for (const site of ['HO', 'S02']) {
      for (const row of await d.getByRole('radiogroup', { name: new RegExp(` in ${site}$`) }).all()) await row.getByText('–', { exact: true }).click();
    }
    await app.shot(boss, 'a1-new-user');
    await save();
    const row = boss.getByRole('row', { name: /Testkeeper Ali/ });
    await row.waitFor();
    expect(await row.getByRole('cell').nth(2).textContent()).toBe('S01');

    keeper = await app.signIn('t_e2ea_keeper', PW, { width: 390, height: 800 });
    await keeper.getByText('Block 1').first().waitFor();
    expect(await keeper.getByText(/Block 2|Head Office/).count()).toBe(0);
    await app.shot(keeper, 'a2-keeper-home');
    for (const page of ['users', 'company', 'backups', 'audit', 'projects', 'platform/companies']) {
      await keeper.goto(`${app.url}/${page}`);
      await keeper.waitForURL(`${app.url}/`);
    }
  });

  it('a right given in Users works at once, and no further than it says', async () => {
    const d = await openUser(/Testkeeper Ali/);
    await d.getByLabel('Projects and Sites in S01').getByText('View', { exact: true }).click();
    await save();
    // Only in that site: their other sites stay closed.
    expect(await boss.getByRole('row', { name: /Testkeeper Ali/ }).getByRole('cell').nth(2).textContent()).toBe('S01');
    await keeper.goto(`${app.url}/projects`);
    await keeper.getByText('Canal Road Housing').waitFor();
    expect(await keeper.getByRole('button', { name: /Add (project|site)/ }).count()).toBe(0);
  });

  it('a backup is made, downloaded and brought back', async () => {
    await boss.goto(`${app.url}/backups`);
    await boss.getByRole('button', { name: 'Back up now' }).click();
    await boss.getByText(/Backup made: \d+ records saved/).waitFor();
    const [file] = await Promise.all([boss.waitForEvent('download'), boss.getByRole('button', { name: 'Download' }).click()]);
    const copy = await file.path();
    expect(fs.statSync(copy).size).toBeGreaterThan(500);

    // Something changes after the backup: a site is renamed and a user added.
    const co = await admin.company.findUniqueOrThrow({ where: { code: 'T_E2EA' } });
    await admin.site.updateMany({ where: { tenantId: co.id, code: 'S01' }, data: { name: 'Wrong name' } });
    await makeUser('t_e2ea_later', PW, 'user', co.id);

    await boss.getByRole('button', { name: 'Restore from a file…' }).click();
    const d = boss.getByRole('dialog');
    await d.locator('input[type=file]').setInputFiles({ name: 'copy.json.gz', mimeType: 'application/gzip', buffer: fs.readFileSync(copy) });
    await d.getByLabel(/Type T_E2EA to confirm/).fill('WRONG');
    await d.getByRole('button', { name: 'Replace all data' }).click();
    await d.getByText('That is not the company code.').waitFor();
    expect((await admin.site.findFirstOrThrow({ where: { tenantId: co.id, code: 'S01' } })).name).toBe('Wrong name');
    await app.shot(boss, 'a3-restore');
    await d.getByLabel(/Type T_E2EA to confirm/).fill('t_e2ea');
    await d.getByRole('button', { name: 'Replace all data' }).click();
    await boss.getByText(/^Restored:/).waitFor();
    await boss.getByText('Before a restore').waitFor();
    await app.shot(boss, 'a4-restored');
    expect((await admin.site.findFirstOrThrow({ where: { tenantId: co.id, code: 'S01' } })).name).toBe('Block 1');
    expect((await admin.user.findUniqueOrThrow({ where: { loginId: 't_e2ea_later' } })).isActive).toBe(false);

    // The timekeeper has to sign in again, with the same rights as before.
    await keeper.goto(`${app.url}/projects`);
    await keeper.getByPlaceholder('User ID').waitFor();
    await keeper.context().close();
    keeper = await app.signIn('t_e2ea_keeper', PW);
    await keeper.goto(`${app.url}/projects`);
    await keeper.getByText('Canal Road Housing').waitFor();
  });

  it('switching a user off signs them out', async () => {
    const d = await openUser(/Testkeeper Ali/);
    await d.getByLabel('Can sign in').first().click();
    await save();
    await keeper.reload();
    await keeper.getByPlaceholder('User ID').waitFor();
    await keeper.getByPlaceholder('User ID').fill('t_e2ea_keeper');
    await keeper.getByPlaceholder('Password').fill(PW);
    await keeper.getByRole('button', { name: 'Sign in', exact: true }).click();
    await keeper.getByText(/switched off/).waitFor();
  });

  it('the platform owner\'s work is in their own log, never in the company\'s', async () => {
    const platform = await app.signIn('t_e2ea_platform', PW);
    await platform.goto(`${app.url}/platform/companies`);
    await platform.getByRole('row', { name: /T_E2EA/ }).getByRole('button', { name: 'Reset administrator password' }).click();
    await platform.getByRole('dialog').getByLabel('New password').fill(PW);
    await platform.getByRole('button', { name: 'Set password' }).click();
    await platform.getByText(/New password set for/).waitFor();
    await platform.goto(`${app.url}/platform/audit?action=password_reset`);
    await platform.getByRole('cell', { name: 'password reset user' }).first().waitFor();
    await app.shot(platform, 'a5-platform-log');

    await boss.context().close();
    boss = await app.signIn('t_e2ea_boss', PW); // the reset signed them out
    await boss.goto(`${app.url}/audit?action=password_reset`);
    await boss.getByText('No changes in these dates.').waitFor();
    await boss.goto(`${app.url}/audit?action=restore`);
    await boss.getByRole('cell', { name: 'restore company' }).waitFor();
    expect(app.problems).toEqual([]);
  });
});
