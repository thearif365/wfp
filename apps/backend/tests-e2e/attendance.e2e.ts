import { addDays, MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// A timekeeper enters the day on a phone, in English and in Urdu, and submits it. HR opens it again from the office.
const PW = 'Et#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let keeper: Page, hr: Page;
let tenantId = '';
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const line = (p: Page, name: string) => p.getByRole('listitem', { name, exact: true });

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2AT', MODULE_KEYS);
  tenantId = company.id;
  await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  // No weekly holiday, so the test says the same on every day of the week.
  await admin.rule.create({ data: { tenantId, key: 'week.holidays', value: { days: [] }, before: { days: [0] }, fromDate: new Date('2020-01-01'), status: 'active', reason: 'Test', createdBy: 'Test', createdById: tenantId } });
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id } });
  const canal = await admin.site.create({ data: { tenantId, code: 'S01', name: 'Canal Road Site', projectId: p.id } });
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  for (const [i, name] of ['Aslam Khan', 'Bashir Ahmed', 'Danish Ali', 'Ejaz Hussain', 'Faisal Mehmood', 'Ghulam Rasool'].entries()) {
    await admin.employee.create({ data: {
      tenantId, number: `L-000${i + 1}`, category: 'labor', name, designationId: mason.id, joiningDate: new Date('2026-01-01'),
      assignments: { create: [{ siteId: canal.id, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: 1500, setBy: 'Test' }] },
    } });
  }
  for (const [id, role, sites] of [['keeper', 'timekeeper', [canal.id]], ['hr', 'hr-manager', [site.id, canal.id]]] as const) {
    const u = await makeUser(`t_e2at_${id}`, PW, 'user', tenantId);
    for (const s of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: s, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  app = await startApp();
  keeper = await app.signIn('t_e2at_keeper', PW, { width: 390, height: 800 });
  hr = await app.signIn('t_e2at_hr', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2AT'); await admin.$disconnect(); });

describe('the daily register in a browser', () => {
  it('is the first page of a timekeeper, with the people of today, and no wage', async () => {
    await keeper.getByRole('heading', { name: 'Daily Attendance' }).waitFor();
    await line(keeper, 'Aslam Khan').waitFor();
    expect(await keeper.locator('.register-line').count()).toBe(6);
    expect(await keeper.getByText('1,500').count()).toBe(0);
    expect(await wide(keeper)).toBeLessThanOrEqual(0);
    await app.shot(keeper, 'at1-phone-new');
  });

  it('everybody present in one press, then the exceptions, overtime and a note', async () => {
    await keeper.getByRole('button', { name: 'All present', exact: true }).click();
    await line(keeper, 'Bashir Ahmed').getByRole('button', { name: 'Absent' }).click();
    await line(keeper, 'Danish Ali').getByRole('button', { name: 'Half day' }).click();
    await line(keeper, 'Ejaz Hussain').getByRole('combobox', { name: 'Other' }).selectOption({ label: 'Unpaid leave' });
    const a = line(keeper, 'Aslam Khan');
    await a.getByRole('button', { name: /One hour more/ }).click();
    await a.getByRole('button', { name: /One hour more/ }).click();
    expect(await a.getByRole('textbox', { name: 'Overtime' }).inputValue()).toBe('2');
    await a.getByRole('button', { name: /Add a note/ }).click();
    await a.getByRole('textbox', { name: 'Note' }).fill('Night pour');
    expect(await line(keeper, 'Danish Ali').getByRole('textbox', { name: 'Hours' }).inputValue()).toBe('4');
    expect(await line(keeper, 'Bashir Ahmed').getByRole('textbox').count()).toBe(0);
    await keeper.getByText('2 h overtime').waitFor();
    await app.shot(keeper, 'at2-phone-marked');
  });

  it('what is not saved survives a look at another day; a draft survives everything', async () => {
    await keeper.getByRole('button', { name: 'Day before' }).click();
    await keeper.getByText('Not saved yet:').waitFor();
    await keeper.getByRole('button', { name: /, Labor$/ }).click();
    expect(await line(keeper, 'Aslam Khan').getByRole('textbox', { name: 'Note' }).inputValue()).toBe('Night pour');
    // No signal at the site: it says so, and the marks stay.
    await keeper.route('**/api/v1/attendance/register', (x) => x.abort());
    await keeper.getByRole('button', { name: 'Save draft' }).click();
    await keeper.getByText(/Your marks are still here/).waitFor();
    await keeper.unroute('**/api/v1/attendance/register');
    app.problems.length = 0; // the browser complains about the lost request, as it should
    await keeper.getByRole('button', { name: 'Save draft' }).click();
    await keeper.getByText('Draft', { exact: true }).first().waitFor();
    await keeper.reload();
    await line(keeper, 'Aslam Khan').waitFor();
    expect(await line(keeper, 'Bashir Ahmed').getByRole('button', { name: 'Absent' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('says what is wrong before sending it', async () => {
    const a = line(keeper, 'Aslam Khan');
    await a.getByRole('textbox', { name: 'Overtime' }).fill('6');
    await a.getByText('At most 4 hours of overtime.').waitFor();
    await keeper.getByRole('button', { name: 'Submit', exact: true }).click();
    await keeper.getByText('Please correct the lines marked in red.').waitFor();
    await a.getByRole('textbox', { name: 'Overtime' }).fill('2');
    await line(keeper, 'Ghulam Rasool').getByRole('button', { name: 'Present' }).click(); // pressed again: not marked
    await keeper.getByRole('button', { name: 'Submit', exact: true }).click();
    await keeper.getByText('1 person not marked yet.', { exact: false }).waitFor();
    expect(await keeper.locator('.register-line').count()).toBe(1);
    await line(keeper, 'Ghulam Rasool').getByRole('button', { name: 'Present' }).click();
    await line(keeper, 'Aslam Khan').waitFor(); // the last one is marked: everyone is back, and the message is gone
    expect(await keeper.getByText('not marked yet.', { exact: false }).count()).toBe(0);
  });

  it('works in Urdu, right to left, and submits from there', async () => {
    await keeper.getByRole('radio', { name: 'اردو' }).click();
    await keeper.getByRole('heading', { name: 'روزانہ حاضری' }).waitFor();
    expect(await keeper.locator('.register-page').evaluate((e) => getComputedStyle(e).direction)).toBe('rtl');
    await line(keeper, 'Bashir Ahmed').getByRole('button', { name: 'غیر حاضر' }).waitFor();
    expect(await wide(keeper)).toBeLessThanOrEqual(0);
    await app.shot(keeper, 'at3-phone-urdu');
    await keeper.getByRole('button', { name: 'جمع کرائیں' }).click();
    await app.shot(keeper, 'at4-phone-urdu-ask');
    await keeper.getByRole('alertdialog').or(keeper.getByRole('dialog')).getByRole('button', { name: 'جمع کرائیں' }).click();
    await keeper.getByText('بند', { exact: true }).first().waitFor();
    expect(await keeper.getByRole('button', { name: 'جمع کرائیں' }).count()).toBe(0);
    await app.shot(keeper, 'at5-phone-urdu-locked');
    await keeper.getByRole('radio', { name: 'English' }).click();
    await keeper.getByText(/Submitted by Test t_e2at_keeper.*If something is wrong, press Correct/).waitFor();
    expect(await admin.attendanceEntry.count({ where: { tenantId } })).toBe(6);
  });

  it('HR sees it with the wages and opens it again', async () => {
    await hr.getByRole('link', { name: 'Daily Attendance', exact: true }).first().click();
    await hr.getByRole('combobox', { name: 'Site', exact: true }).selectOption({ label: 'Canal Road Site' });
    const a = line(hr, 'Aslam Khan');
    await a.getByText(/1,500/).waitFor();
    await a.getByText('waits for HR').waitFor();
    await app.shot(hr, 'at6-office-locked');
    await hr.getByRole('button', { name: 'Open again' }).click();
    const d = hr.getByRole('dialog');
    await d.getByLabel(/^Reason/).fill('Bashir came after lunch');
    await d.getByRole('button', { name: 'Open again' }).click();
    await d.waitFor({ state: 'detached' });
    await hr.getByText('HR opened this sheet again.', { exact: false }).waitFor();
    await app.shot(hr, 'at7-office-open');
    for (const [name, width, height] of [['at9-tablet', 820, 1100], ['at10-small-office', 1100, 800], ['at11-hr-phone', 390, 800]] as const) {
      await hr.setViewportSize({ width, height });
      await app.shot(hr, name);
      expect(await wide(hr), name).toBeLessThanOrEqual(0);
    }
    await hr.setViewportSize({ width: 1280, height: 850 });
    await hr.evaluate(() => { document.documentElement.dataset.view = 'classic'; });
    await app.shot(hr, 'at12-classic');
    await hr.evaluate(() => { document.documentElement.dataset.view = 'modern'; document.documentElement.dataset.size = 'large'; });
    await app.shot(hr, 'at13-large');
    expect(await wide(hr), 'large').toBeLessThanOrEqual(0);
    await admin.user.update({ where: { loginId: 't_e2at_hr' }, data: { themeKey: 'dark' } });
    await hr.reload();
    await hr.locator('html[data-theme="dark"]').waitFor({ state: 'attached' });
    await line(hr, 'Danish Ali').waitFor();
    await app.shot(hr, 'at14-dark');
  });

  it('two people on one sheet: the second is told, and loads it again', async () => {
    await keeper.reload();
    await line(keeper, 'Bashir Ahmed').getByRole('button', { name: 'Half day' }).click();
    await line(hr, 'Danish Ali').getByRole('button', { name: 'Present' }).click();
    await hr.getByRole('button', { name: 'Save draft' }).click();
    await hr.getByText('Saved.').waitFor();
    await keeper.getByRole('button', { name: 'Save draft' }).click();
    await keeper.getByText(/Someone else has changed this sheet/).waitFor();
    await keeper.getByRole('button', { name: 'Load it again' }).click();
    await expect.poll(() => line(keeper, 'Danish Ali').getByRole('button', { name: 'Present' }).getAttribute('aria-pressed')).toBe('true');
    expect(await line(keeper, 'Bashir Ahmed').getByRole('button', { name: 'Absent' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('on paper it is a plain table; a holiday is said at the top; no errors in the browser', async () => {
    await admin.rule.updateMany({ where: { tenantId, key: 'week.holidays' }, data: { value: { days: [new Date(`${day(-1)}T00:00:00Z`).getUTCDay()] } } });
    await hr.getByRole('button', { name: 'Day before' }).click();
    await hr.getByText('Weekly holiday. Mark who worked as present.').waitFor();
    await hr.getByRole('button', { name: 'All holiday' }).click();
    await hr.getByText('6 Holiday').waitFor();
    await hr.emulateMedia({ media: 'print' });
    expect(await hr.getByRole('table').getByRole('row').count()).toBe(7);
    expect(await hr.locator('.register').isVisible()).toBe(false);
    await app.shot(hr, 'at8-paper');
    await hr.emulateMedia({ media: 'screen' });
    expect(app.problems).toEqual([]);
  });
});
