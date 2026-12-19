import { MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// HR fills the holidays of next year, gives one site its own, and adds an attendance status. An HR officer only looks.
const PW = 'Et#12345';
const NEXT = Number(todayIn('Asia/Karachi').slice(0, 4)) + 1;
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page;
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const go = (p: Page, path: string) => p.goto(new URL(path, p.url()).href);

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2CA', MODULE_KEYS);
  const tenantId = company.id;
  await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id } });
  const canal = await admin.site.create({ data: { tenantId, code: 'S01', name: 'Canal Road Site', projectId: p.id } });
  for (const [id, role] of [['hr', 'hr-manager'], ['officer', 'hr-officer']] as const) {
    const u = await makeUser(`t_e2ca_${id}`, PW, 'user', tenantId);
    for (const s of [site.id, canal.id]) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: s, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  app = await startApp();
  hr = await app.signIn('t_e2ca_hr', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2CA'); await admin.$disconnect(); });

describe('public holidays and attendance statuses in a browser', () => {
  it('fills a whole year at once', async () => {
    await hr.getByRole('link', { name: 'Public Holidays', exact: true }).first().click();
    await hr.getByText(/No public holidays in/).waitFor();
    await hr.getByRole('button', { name: 'Fill a year' }).click();
    const d = hr.getByRole('dialog');
    await d.getByLabel('Year').selectOption(String(NEXT));
    await d.getByRole('checkbox', { name: /Iqbal Day/ }).uncheck();
    await app.shot(hr, 'c1-fill');
    await d.getByRole('button', { name: /^Add \d+$/ }).click();
    await d.waitFor({ state: 'detached' });
    await hr.getByRole('row', { name: /Eid-ul-Fitr/ }).getByText('Expected date').waitFor();
    expect(await hr.getByRole('row', { name: /Iqbal Day/ }).count()).toBe(0);
    await app.shot(hr, 'c2-year');
    await hr.getByRole('button', { name: 'Fill a year' }).click();
    await hr.getByText('already in the calendar').first().waitFor();
    expect(await hr.getByRole('checkbox', { checked: true }).count()).toBe(1); // only Iqbal Day is still offered
    await hr.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  });

  it('one site works on a company holiday, and a second holiday on a day is refused', async () => {
    await hr.getByRole('button', { name: 'Add holiday', exact: true }).first().click();
    const d = hr.getByRole('dialog');
    await d.getByLabel('Name', { exact: true }).fill('Work at Canal Road');
    await d.getByLabel(/^Name in Urdu/).fill('کام کا دن');
    await d.getByLabel('First day').fill(`${NEXT}-08-14`);
    expect(await d.getByLabel('Last day').inputValue()).toBe(`${NEXT}-08-14`);
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.getByText(/Independence Day is already on 14\/08/).waitFor();
    await d.getByLabel('Counts for').selectOption('site');
    await d.getByLabel(/^Site/).selectOption({ label: 'Canal Road Site' });
    await d.getByLabel(/^Labor/).selectOption('none');
    await d.getByLabel(/^Staff/).selectOption('none');
    await app.shot(hr, 'c3-form');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await hr.getByRole('row', { name: /Work at Canal Road/ }).getByText('A working day').first().waitFor();
  });

  it('a status of the company\'s own, with a suggested mark and an Urdu name', async () => {
    await hr.getByRole('link', { name: 'Attendance Statuses', exact: true }).first().click();
    await hr.getByText('غیر حاضر').waitFor();
    await app.shot(hr, 'c4-statuses');
    await hr.getByRole('button', { name: 'Add status', exact: true }).click();
    const d = hr.getByRole('dialog');
    await d.getByLabel('Name', { exact: true }).fill('Site visit');
    await d.getByLabel(/^Mark/).press('Tab');
    expect(await d.getByLabel(/^Mark/).inputValue()).toBe('SV');
    await d.getByLabel(/^Name in Urdu/).fill('سائٹ کا دورہ');
    await app.shot(hr, 'c5-status');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await hr.getByRole('cell', { name: 'Absent', exact: true }).click();
    await d.getByRole('switch').click();
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.getByText(/No status for "Absent" would be left/).waitFor();
    await d.getByRole('button', { name: 'Cancel' }).click();
    await hr.getByRole('alertdialog').getByRole('button', { name: 'Close without saving' }).click();
  });

  it('works on a phone and in a dark theme', async () => {
    await hr.setViewportSize({ width: 390, height: 844 });
    await hr.getByText('Site visit').waitFor();
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'c6-phone-statuses');
    await go(hr, '/holidays');
    await hr.getByLabel('Year').selectOption(String(NEXT));
    await hr.getByText('Kashmir Day').waitFor();
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'c7-phone-holidays');
    await hr.getByRole('button', { name: 'Fill a year' }).click();
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'c8-phone-fill');
    await hr.setViewportSize({ width: 1280, height: 850 });
    await admin.user.update({ where: { loginId: 't_e2ca_hr' }, data: { themeKey: 'dark' } });
    await hr.reload();
    await hr.locator('html[data-theme="dark"]').waitFor({ state: 'attached' });
    await hr.getByLabel('Year').selectOption(String(NEXT));
    await hr.getByText('Kashmir Day').waitFor();
    await app.shot(hr, 'c9-dark');
  });

  it('an HR officer sees them and cannot change them', async () => {
    const officer = await app.signIn('t_e2ca_officer', PW);
    await go(officer, '/holidays');
    await officer.getByLabel('Year').selectOption(String(NEXT));
    await officer.getByText('Kashmir Day').click();
    await officer.getByRole('dialog').getByRole('button', { name: 'Close' }).last().waitFor();
    expect(await officer.getByRole('dialog').getByLabel('Name', { exact: true }).isDisabled()).toBe(true);
    expect(await officer.getByRole('button', { name: /^(Save|Delete|Add holiday|Fill a year)$/ }).count()).toBe(0);
    expect(app.problems).toEqual([]);
  });
});
