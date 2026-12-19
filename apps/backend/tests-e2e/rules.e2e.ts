import { addDays, formatDate, MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// The HR manager changes rules for the company, a site and one person; a timekeeper does not see them.
const PW = 'Et#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page;
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);
const shown = (n: number) => formatDate(day(n), 'DD/MM/YYYY');
const open = async (question: string) => {
  await hr.goto(new URL('/rules', hr.url()).href);
  await hr.getByRole('link', { name: question }).click();
  await hr.getByRole('heading', { name: question }).waitFor();
};

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2RU', MODULE_KEYS);
  const tenantId = company.id;
  await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id } });
  const canal = await admin.site.create({ data: { tenantId, code: 'S01', name: 'Canal Road Site', projectId: p.id } });
  for (const [id, role, sites] of [['hr', 'hr-manager', [site.id, canal.id]], ['tk', 'timekeeper', [canal.id]]] as const) {
    const u = await makeUser(`t_e2ru_${id}`, PW, 'user', tenantId);
    for (const s of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: s, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  await admin.employee.create({ data: {
    tenantId, number: 'L-0001', category: 'labor', name: 'Crew One', cnic: '2222200000001', designationId: mason.id, joiningDate: new Date('2026-07-01'),
    assignments: { create: [{ siteId: canal.id, fromDate: new Date('2026-07-01') }] },
  } });
  app = await startApp();
  hr = await app.signIn('t_e2ru_hr', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2RU'); await admin.$disconnect(); });

describe('HR and payroll rules in a browser', () => {
  it('shows every rule with its value today', async () => {
    await hr.getByRole('link', { name: 'HR and Payroll Rules', exact: true }).first().click();
    const row = hr.getByRole('row', { name: /How many days of paid leave a month/ });
    await row.getByText('4 days').waitFor();
    await row.getByText('None').waitFor();
    await app.shot(hr, 'r1-rules');
    await hr.getByPlaceholder('Filter this list').fill('divided');
    expect(await hr.getByRole('link', { name: /By what is a salary divided/ }).count()).toBe(1);
    expect(await hr.getByRole('link', { name: /How many days of paid leave/ }).count()).toBe(0);
  });

  it('a temporary rule for labor: the old value comes back by itself', async () => {
    await open('How long is a full working day?');
    await hr.getByText('Nobody has changed this rule yet.').waitFor();
    await hr.getByRole('button', { name: 'Change', exact: true }).click();
    const d = hr.getByRole('dialog');
    await d.getByLabel('Labor or staff').selectOption('labor');
    await d.getByLabel(/^Hours/).fill('30');
    await d.getByLabel('First day').fill(day(5));
    await d.getByRole('switch').click();
    await d.getByLabel('Last day').fill(day(20));
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.getByText('Hours: enter a number from 1 to 24.').waitFor();
    await d.getByLabel(/^Hours/).fill('6');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.getByText('Enter the reason.').waitFor();
    await d.getByLabel('Reason', { exact: true }).fill('Ramadan hours');
    await app.shot(hr, 'r2-form');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    const row = hr.getByRole('row', { name: /Ramadan hours/ });
    await row.getByText('Planned').waitFor();
    await row.getByText(shown(20)).waitFor();
    await app.shot(hr, 'r3-rule');
    await hr.getByRole('link', { name: 'HR and Payroll Rules' }).first().click();
    await hr.getByText(`From ${shown(5)}: 6 hours`).waitFor();
  });

  it('a site and a person get their own value, and a wider change says who keeps theirs', async () => {
    await open('What is one hour of overtime worth?');
    await hr.getByRole('button', { name: 'Change', exact: true }).click();
    let d = hr.getByRole('dialog');
    await d.getByLabel('Counts for').selectOption('site');
    await d.getByLabel(/^Site/).selectOption({ label: 'Canal Road Site' });
    await d.getByLabel('Hourly rate').selectOption('fixed');
    await d.getByLabel(/^Amount per hour/).fill('300');
    await d.getByLabel('Reason', { exact: true }).fill('Agreed with the crew');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await hr.getByRole('row', { name: /Canal Road Site/ }).getByText('In force').waitFor();

    await hr.getByRole('button', { name: 'Change', exact: true }).click();
    d = hr.getByRole('dialog');
    await d.getByText('These keep their own value: Canal Road Site.').waitFor();
    await d.getByLabel('Counts for').selectOption('employee');
    await d.getByPlaceholder('Name or number').fill('crew');
    await d.getByRole('button', { name: /Crew One/ }).click();
    await d.getByText('Without this change: 300 per hour').waitFor();
    await d.getByLabel(/^Amount per hour/).fill('350');
    await d.getByLabel('Reason', { exact: true }).fill('Foreman');
    await app.shot(hr, 'r4-person');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await hr.getByRole('row', { name: /Crew One/ }).getByText('350 per hour').waitFor();

    await hr.goto(new URL('/rules', hr.url()).href);
    await hr.getByLabel('Show the rules for').selectOption({ label: 'Canal Road Site' });
    const row = hr.getByRole('row', { name: /What is one hour of overtime worth/ });
    await row.getByText('Set for Canal Road Site').first().waitFor();
    await row.getByText('2 places or people').waitFor();
    await app.shot(hr, 'r5-site');
  });

  it('rules that contradict each other are refused, and a rule can be ended or taken back', async () => {
    await open('What about leave above the allowance?');
    await hr.getByRole('button', { name: 'Change', exact: true }).click();
    const d = hr.getByRole('dialog');
    await d.getByLabel('Answer').selectOption('next');
    await d.getByLabel('Reason', { exact: true }).fill('Try');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.getByText(/but there is no paid leave/).waitFor(); // labor has none
    await d.getByLabel('Labor or staff').selectOption('staff');
    await d.getByLabel('Answer').selectOption('next');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await hr.getByRole('button', { name: 'Remove', exact: true }).click();
    await hr.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
    await hr.getByText('Nothing in force or planned').waitFor();
    await hr.getByRole('radio', { name: 'With history' }).click();
    await hr.getByText('Removed', { exact: true }).first().waitFor();

    await open('What is one hour of overtime worth?');
    await hr.getByRole('row', { name: /Canal Road Site/ }).getByRole('button', { name: 'End it' }).click();
    const e = hr.getByRole('dialog');
    await e.getByLabel('Reason', { exact: true }).fill('Agreement over');
    await e.getByRole('button', { name: 'End it' }).click();
    await e.waitFor({ state: 'detached' });
    await hr.getByRole('row', { name: /Canal Road Site/ }).getByText('Ended: Agreement over').waitFor();
  });

  it('a pay schedule shows the periods that follow, and weekly holidays are picked by name', async () => {
    await open('When are workers paid?');
    await hr.getByRole('button', { name: 'Change', exact: true }).click();
    const d = hr.getByRole('dialog');
    await d.getByLabel('Pay periods').selectOption('own');
    await d.getByLabel(/^Periods start on days/).fill('1, 11, 21');
    await d.getByText(/Pay periods: .*10\/.* · /).waitFor();
    await app.shot(hr, 'r6-schedule');
    await d.getByRole('button', { name: 'Cancel' }).click();
    await hr.getByRole('alertdialog').getByRole('button', { name: 'Close without saving' }).click();

    await open('Which days are the weekly holiday?');
    await hr.getByRole('button', { name: 'Change', exact: true }).click();
    await hr.getByRole('dialog').getByRole('button', { name: 'Friday' }).click();
    await hr.getByRole('dialog').getByLabel('Reason', { exact: true }).fill('Friday off as well');
    await app.shot(hr, 'r7-days');
    await hr.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
    await hr.getByRole('dialog').waitFor({ state: 'detached' });
    await hr.getByRole('cell', { name: /^Sunday, Friday/ }).waitFor();
  });

  it('works in Classic, in a dark theme and on a phone', async () => {
    await hr.goto(new URL('/rules', hr.url()).href);
    await hr.getByText('Sunday, Friday').first().waitFor();
    await hr.evaluate(() => { document.documentElement.dataset.view = 'classic'; });
    await app.shot(hr, 'r8-classic');
    await hr.evaluate(() => { document.documentElement.dataset.view = 'modern'; });
    await admin.user.update({ where: { loginId: 't_e2ru_hr' }, data: { themeKey: 'dark' } });
    await hr.reload();
    await hr.locator('html[data-theme="dark"]').waitFor({ state: 'attached' });
    await open('What is one hour of overtime worth?');
    await app.shot(hr, 'r8-dark');
    await admin.user.update({ where: { loginId: 't_e2ru_hr' }, data: { themeKey: null } });
    await hr.goto(new URL('/rules', hr.url()).href);
    await hr.getByText('Sunday, Friday').first().waitFor();
    await hr.setViewportSize({ width: 390, height: 844 });
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'r9-phone');
    await hr.getByRole('link', { name: 'What is one hour of overtime worth?' }).click();
    await hr.getByRole('button', { name: 'Change', exact: true }).waitFor();
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'r10-phone-rule');
    await hr.getByRole('button', { name: 'Change', exact: true }).click();
    await app.shot(hr, 'r11-phone-form');
    await hr.setViewportSize({ width: 1280, height: 850 });
  });

  it('a timekeeper has no rules page', async () => {
    const tk = await app.signIn('t_e2ru_tk', PW);
    expect(await tk.getByRole('link', { name: 'HR and Payroll Rules' }).count()).toBe(0);
    await tk.goto(new URL('/rules', tk.url()).href);
    await tk.waitForURL((u) => u.pathname === '/');
    expect(app.problems).toEqual([]);
  });
});
