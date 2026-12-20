import { addDays, MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// A timekeeper asks for corrections on a phone, HR decides in the office, and approves the overtime.
const PW = 'Ec#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let keeper: Page, hr: Page;
let tenantId = '';
const day = addDays(todayIn('Asia/Karachi'), -1);
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const line = (p: Page, name: string) => p.getByRole('listitem', { name, exact: true });
const rowOf = (p: Page, name: string) => p.getByRole('row').filter({ hasText: name });

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2CO', MODULE_KEYS);
  tenantId = company.id;
  await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id } });
  const canal = await admin.site.create({ data: { tenantId, code: 'S01', name: 'Canal Road Site', projectId: p.id } });
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  const present = await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'P' } });
  const at = new Date(`${day}T13:30:00Z`), date = new Date(day);
  const sheet = await admin.attendanceDay.create({ data: { tenantId, siteId: canal.id, date, category: 'labor', status: 'submitted', submittedBy: 'Test t_e2co_keeper', submittedById: tenantId, submittedAt: at, lockedAt: at } });
  for (const [i, name] of ['Aslam Khan', 'Bashir Ahmed', 'Danish Ali', 'Ejaz Hussain', 'Faisal Mehmood'].entries()) {
    const e = await admin.employee.create({ data: {
      tenantId, number: `L-000${i + 1}`, category: 'labor', name, designationId: mason.id, joiningDate: new Date('2026-01-01'),
      assignments: { create: [{ siteId: canal.id, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: 1500, setBy: 'Test' }] },
    } });
    await admin.attendanceEntry.create({ data: { tenantId, dayId: sheet.id, date, employeeId: e.id, statusId: present.id, hours: 8, overtime: i % 2 ? 0 : 2, overtimeStatus: i % 2 ? 'none' : 'pending', remarks: i ? null : 'Concrete pour' } });
  }
  for (const [id, role, sites] of [['keeper', 'timekeeper', [canal.id]], ['hr', 'hr-manager', [site.id, canal.id]]] as const) {
    const u = await makeUser(`t_e2co_${id}`, PW, 'user', tenantId);
    for (const s of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: s, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  app = await startApp();
  keeper = await app.signIn('t_e2co_keeper', PW, { width: 390, height: 800 });
  hr = await app.signIn('t_e2co_hr', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2CO'); await admin.$disconnect(); });

describe('corrections and overtime in a browser', () => {
  it('the timekeeper asks for a correction on a locked day', async () => {
    await keeper.getByRole('button', { name: 'Day before' }).click();
    await line(keeper, 'Bashir Ahmed').getByRole('button', { name: /^Correct/ }).click();
    const d = keeper.getByRole('dialog', { name: 'Correct this line' });
    await d.getByRole('button', { name: 'Send to HR' }).click();
    await d.getByText('Nothing is different yet.').waitFor();
    await d.getByRole('button', { name: 'Half day' }).click();
    await d.getByRole('button', { name: 'Send to HR' }).click();
    await d.getByText('Write why it must change.').waitFor();
    await d.getByLabel(/^Why/).fill('Left at noon');
    expect(await wide(keeper)).toBeLessThanOrEqual(0);
    await app.shot(keeper, 'co1-phone-form');
    await d.getByRole('button', { name: 'Send to HR' }).click();
    await d.waitFor({ state: 'detached' });
    await line(keeper, 'Bashir Ahmed').getByText('Correction waits for HR').waitFor();
    expect(await line(keeper, 'Bashir Ahmed').getByText('Present').count()).toBe(1);
    expect(await line(keeper, 'Bashir Ahmed').getByRole('button').count()).toBe(0);
    await app.shot(keeper, 'co2-phone-waits');
  });

  it('and in Urdu', async () => {
    await keeper.getByRole('radio', { name: 'اردو' }).click();
    await line(keeper, 'Danish Ali').getByRole('button', { name: /^درست کریں/ }).click();
    const d = keeper.getByRole('dialog', { name: 'حاضری درست کریں' });
    await d.getByRole('button', { name: 'غیر حاضر' }).click();
    await d.getByLabel(/^وجہ/).fill('غلطی سے لگ گئی');
    expect(await d.evaluate((e) => getComputedStyle(e).direction)).toBe('rtl');
    expect(await wide(keeper)).toBeLessThanOrEqual(0);
    await app.shot(keeper, 'co3-phone-urdu');
    await d.getByRole('button', { name: 'ایچ آر کو بھیجیں' }).click();
    await d.waitFor({ state: 'detached' });
    await keeper.getByRole('radio', { name: 'English' }).click();
  });

  it('HR approves one, refuses the other with a note', async () => {
    await hr.getByRole('link', { name: 'Corrections', exact: true }).first().click();
    await rowOf(hr, 'Bashir Ahmed').getByText('Half day, 4 h').waitFor();
    await app.shot(hr, 'co4-office-waiting');
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await rowOf(hr, 'Bashir Ahmed').getByRole('button', { name: 'Approve' }).click();
    await hr.getByText(/Change Bashir Ahmed on .* to "Half day, 4 h"\?/).waitFor();
    await hr.getByRole('alertdialog').or(hr.getByRole('dialog')).getByRole('button', { name: 'Approve' }).click();
    await rowOf(hr, 'Bashir Ahmed').getByText('Corrected').waitFor();
    await rowOf(hr, 'Danish Ali').getByRole('button', { name: 'Refuse' }).click();
    const d = hr.getByRole('dialog', { name: 'Refuse the correction' });
    await d.getByLabel(/^Note/).fill('The gate book says he came');
    await d.getByRole('button', { name: 'Refuse' }).click();
    await rowOf(hr, 'Danish Ali').getByText('The gate book says he came').waitFor();
    await app.shot(hr, 'co5-office-decided');
    // The date leads to the register of that day.
    await rowOf(hr, 'Bashir Ahmed').getByRole('link').click();
    await line(hr, 'Bashir Ahmed').getByText('Half day').waitFor();
    await line(hr, 'Bashir Ahmed').getByText('Corrected').waitFor();
    await app.shot(hr, 'co6-office-register');
  });

  it('HR corrects at once, without asking anybody', async () => {
    await line(hr, 'Ejaz Hussain').getByRole('button', { name: /^Correct/ }).click();
    const d = hr.getByRole('dialog', { name: 'Correct this line' });
    await d.getByRole('button', { name: 'Absent' }).click();
    await d.getByLabel(/^Why/).fill('Seen at another site');
    await app.shot(hr, 'co7-office-form');
    await d.getByRole('button', { name: 'Correct now' }).click();
    await line(hr, 'Ejaz Hussain').getByText('Absent').waitFor();
  });

  it('overtime: all waiting approved in one go, then one refused', async () => {
    await hr.getByRole('link', { name: 'Overtime Approval', exact: true }).first().click();
    await rowOf(hr, 'Aslam Khan').waitFor();
    expect(await hr.getByRole('row').count()).toBe(4); // the heading and three people
    await hr.getByText('6 hours of overtime in this list.').waitFor();
    await hr.getByRole('button', { name: 'Pick all waiting' }).click();
    expect(await hr.locator('.table-scroll').evaluate((t) => t.scrollWidth - t.clientWidth)).toBeLessThanOrEqual(1); // both buttons can be seen
    await app.shot(hr, 'co8-overtime');
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await hr.getByRole('button', { name: 'Approve 3 (6 h)' }).click();
    await hr.getByRole('alertdialog').or(hr.getByRole('dialog')).getByRole('button', { name: 'Approve' }).click();
    await hr.getByText('No overtime waits for approval.').waitFor();
    await hr.getByRole('combobox', { name: 'Approval' }).selectOption('all');
    await rowOf(hr, 'Faisal Mehmood').getByRole('button', { name: 'Refuse' }).click();
    const d = hr.getByRole('dialog', { name: 'Refuse overtime' });
    await d.getByLabel(/^Note/).fill('Left at five');
    await d.getByRole('button', { name: 'Refuse' }).click();
    await rowOf(hr, 'Faisal Mehmood').getByText('Left at five').waitFor();
    await app.shot(hr, 'co9-overtime-decided');
    await hr.setViewportSize({ width: 390, height: 800 });
    await app.shot(hr, 'co10-overtime-phone');
    expect(await wide(hr)).toBeLessThanOrEqual(0);
  });

  it('the timekeeper sees the answers, and no overtime page; dark theme and Classic view', async () => {
    await keeper.reload();
    await line(keeper, 'Faisal Mehmood').getByText('Left at five').waitFor();
    await keeper.goto(`${app.url}/attendance/corrections`);
    await keeper.getByText('The gate book says he came').waitFor();
    expect(await keeper.getByRole('button', { name: 'Approve' }).count()).toBe(0);
    expect(await keeper.getByRole('link', { name: 'Overtime Approval' }).count()).toBe(0);
    expect(await wide(keeper)).toBeLessThanOrEqual(0);
    await app.shot(keeper, 'co11-phone-list');
    await keeper.goto(`${app.url}/attendance/overtime`);
    await keeper.getByRole('heading', { name: 'Daily Attendance' }).waitFor();

    await hr.setViewportSize({ width: 1280, height: 850 });
    await hr.evaluate(() => { document.documentElement.dataset.view = 'classic'; });
    await app.shot(hr, 'co12-classic');
    await admin.user.update({ where: { loginId: 't_e2co_hr' }, data: { themeKey: 'dark' } });
    await hr.goto(`${app.url}/attendance/corrections`);
    await hr.locator('html[data-theme="dark"]').waitFor({ state: 'attached' });
    await rowOf(hr, 'Danish Ali').waitFor();
    await app.shot(hr, 'co13-dark');
    await hr.emulateMedia({ media: 'print' });
    await app.shot(hr, 'co14-paper');
    expect(app.problems).toEqual([]);
  });
});
