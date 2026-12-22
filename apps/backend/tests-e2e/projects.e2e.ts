import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// A made-up company, clicked through as each kind of user.
const PW = 'Ee#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let boss: Page;

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2E', MODULE_KEYS);
  await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
  await admin.$transaction((tx) => provisionCompany(tx, company.id));
  await makeUser('t_e2e_boss', PW, 'company_owner', company.id);
  await makeUser('t_e2e_keeper', PW, 'user', company.id);
  const hr = await makeUser('t_e2e_hr', PW, 'user', company.id);
  await admin.user.update({ where: { id: hr.id }, data: { newSites: true } });
  await admin.userSite.create({ data: { tenantId: company.id, userId: hr.id, siteId: site.id, permissions: rolePermissions('management', MODULE_KEYS) } });
  app = await startApp();
  boss = await app.signIn('t_e2e_boss', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2E'); await admin.$disconnect(); });

describe('projects and sites in a browser', () => {
  it('the Super Administrator adds a project and its first site', async () => {
    await boss.getByRole('link', { name: 'Projects and Sites', exact: true }).first().click();
    await boss.getByRole('cell', { name: /Head Office/ }).waitFor();
    await app.shot(boss, '1-empty');
    await boss.getByRole('button', { name: 'Add project', exact: true }).click();
    const d = boss.getByRole('dialog');
    await d.getByLabel('Project name').fill('Canal Road Housing');
    await d.getByLabel('Project code').press('Tab'); // the suggested code
    expect(await d.getByLabel('Project code').inputValue()).toBe('CANAL');
    await d.getByLabel('Start date').fill('2026-07-01');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await boss.getByText('Canal Road Housing').waitFor();
    await boss.getByRole('button', { name: 'Add the first site' }).click();
    await app.shot(boss, '13-code-suggestion');
    await d.getByLabel('Code', { exact: false }).first().press('Tab');
    expect(await d.getByLabel('Code', { exact: false }).first().inputValue()).toBe('S01');
    expect(await d.getByLabel('Name', { exact: true }).first().evaluate((el) => el === document.activeElement)).toBe(true);
    await d.getByLabel('Name', { exact: true }).first().fill('Canal Road Site');
    await d.getByLabel('Location').fill('Canal Road, Lahore');
    await d.getByRole('button', { name: 'Add person' }).click();
    await d.getByLabel('Name', { exact: true }).last().fill('Made-up Manager');
    await d.getByRole('button', { name: 'Add person' }).click();
    await d.getByRole('button', { name: 'Add person' }).click();
    await d.getByLabel('Person', { exact: true }).last().selectOption({ label: 'Test t_e2e_keeper' });
    await d.getByLabel('Name', { exact: true }).last().fill('Made-up Supervisor');
    await app.shot(boss, '2-site-form');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await boss.getByText('Needs rights').waitFor();
    await app.shot(boss, '3-list');
  });

  it('the home page shows a board for each site, and what it needs', async () => {
    await boss.goto(app.url);
    const board = boss.locator('a.board', { hasText: 'Canal Road Site' });
    await board.getByText('Timekeeper needs rights').waitFor();
    await app.shot(boss, '9-home');
    await board.click();
    await boss.getByRole('dialog', { name: 'Canal Road Site' }).getByRole('button', { name: 'Cancel' }).click();
  });

  it('gives the timekeeper their rights with one button', async () => {
    await boss.getByRole('cell', { name: /Canal Road Site/ }).click();
    await boss.getByRole('button', { name: 'Give timekeeper rights' }).click();
    await boss.getByRole('button', { name: 'Give timekeeper rights' }).waitFor({ state: 'detached' });
    await app.shot(boss, '4-site-saved');
    await boss.getByRole('button', { name: 'Cancel' }).click();
    expect(await boss.getByText('Needs rights').count()).toBe(0);
  });

  it('a manager who may only look gets the new site, and no Save', async () => {
    const page = await app.signIn('t_e2e_hr', PW);
    await page.goto(`${app.url}/projects`);
    await page.getByRole('cell', { name: /Canal Road Site/ }).click();
    const d = page.getByRole('dialog');
    await d.getByRole('button', { name: 'Close' }).last().waitFor();
    expect(await d.getByRole('button', { name: 'Save', exact: true }).count()).toBe(0);
    expect(await page.getByRole('button', { name: 'Add project', exact: true }).count()).toBe(0);
    expect(await d.getByText('Made-up Manager').count() + await d.locator('input[value="Made-up Manager"]').count()).toBeGreaterThan(0);
    await app.shot(page, '5-read-only');
  });

  it('a timekeeper has no such page, and is sent home from its address', async () => {
    const page = await app.signIn('t_e2e_keeper', PW, { width: 390, height: 800 });
    await page.goto(`${app.url}/projects`);
    await page.waitForURL(`${app.url}/`);
    await app.shot(page, '6-timekeeper-phone');
  });

  it('fits a phone', async () => {
    const page = await app.signIn('t_e2e_boss', PW, { width: 390, height: 800 });
    await page.goto(`${app.url}/projects`);
    await page.getByRole('cell', { name: /Canal Road Site/ }).waitFor();
    await app.shot(page, '7-phone-list');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.getByRole('cell', { name: /Canal Road Site/ }).click();
    await page.getByRole('button', { name: 'Add person' }).scrollIntoViewIfNeeded();
    await app.shot(page, '8-phone-form');
  });

  it('signs out to the sign-in page', async () => {
    for (const [name, width] of [['10-sign-in', 1280], ['11-sign-in-phone', 390]] as const) {
      const page = await app.signIn('t_e2e_boss', PW, { width, height: 800 });
      if (width < 800) await app.shot(page, '12-home-phone');
      if (width < 800) await page.getByRole('button', { name: 'Open menu' }).click();
      await page.getByRole('button', { name: /Super Administrator/ }).click();
      await page.getByRole('button', { name: 'Sign out' }).click();
      await page.getByLabel('User ID').waitFor();
      await page.waitForTimeout(1500);
      await app.shot(page, name);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    }
  });

  it('shows no errors in the browser', () => expect(app.problems).toEqual([]));
});
