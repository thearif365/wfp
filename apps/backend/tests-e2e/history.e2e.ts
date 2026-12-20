import { addDays, MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// Looking back at attendance, and the days a site has not sent. Canal Road was entered until four days ago; Ring Road has only just begun.
const PW = 'Eh#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let keeper: Page, hr: Page;
let tenantId = '';
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);
const shown = (iso: string) => iso.split('-').reverse().join('/');
const lastMonth = addDays(`${day(0).slice(0, 7)}-01`, -1).slice(0, 7);
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const rowOf = (p: Page, name: string) => p.getByRole('row').filter({ hasText: name });

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2HI', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id } });
  const canal = await admin.site.create({ data: { tenantId, code: 'S01', name: 'Canal Road Site', projectId: p.id } });
  const ring = await admin.site.create({ data: { tenantId, code: 'S02', name: 'Ring Road Site', projectId: p.id } });
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  const S = Object.fromEntries((await admin.attendanceStatus.findMany({ where: { tenantId } })).map((s) => [s.code, s.id]));
  const names = ['Aslam Khan', 'Bashir Ahmed', 'Danish Ali', 'Ejaz Hussain', 'Faisal Mehmood', 'Ghulam Rasool', 'Haider Abbas', 'Imran Shah'], ids: string[] = [];
  const add = async (name: string, number: string, siteId: string, from: Date) => (await admin.employee.create({ data: { tenantId, number, category: 'labor', name, designationId: mason.id, joiningDate: from, assignments: { create: [{ siteId, fromDate: from }] } } })).id;
  for (const [i, name] of names.entries()) ids.push(await add(name, `L-000${i + 1}`, canal.id, new Date('2026-01-01')));
  await add('Junaid Iqbal', 'L-0020', ring.id, new Date(day(-2)));
  // A person at work every day of the week, so each of the last days needs a sheet, whatever weekday the test runs on.
  await admin.rule.create({ data: { tenantId, key: 'week.holidays', value: { days: [] }, before: {}, fromDate: new Date(day(-5)), status: 'active', reason: 'x', createdBy: 'Test', createdById: tenantId } });
  let n = 0;
  for (let d = `${lastMonth}-01`; d <= day(-3); d = addDays(d, 1)) {
    const draft = d === day(-3), at = new Date(`${d}T13:30:00Z`), date = new Date(d), off = date.getUTCDay() === 0 && d < day(-5);
    n += 1;
    const sheet = await admin.attendanceDay.create({ data: { tenantId, siteId: canal.id, date, category: 'labor', ...(draft ? {} : { status: 'submitted', submittedBy: 'Test t_e2hi_keeper', submittedById: tenantId, submittedAt: at, lockedAt: at, late: n % 11 === 0 }) } });
    await admin.attendanceEntry.createMany({ data: ids.slice(0, draft ? 3 : 8).map((employeeId, i) => {
      const code = off ? 'H' : (i + n) % 9 === 0 ? 'A' : (i * 3 + n) % 14 === 0 ? 'HD' : (i + n) % 17 === 0 ? 'PL' : 'P', overtime = code === 'P' && (i + n) % 4 === 0 ? 2 : 0;
      return { tenantId, dayId: sheet.id, date, employeeId, statusId: S[code]!, hours: code === 'P' ? 8 : code === 'HD' ? 4 : 0, overtime, overtimeStatus: overtime ? (n % 5 ? 'approved' : 'pending') : 'none' };
    }) });
  }
  for (const [id, role, sites] of [['keeper', 'timekeeper', [canal.id]], ['hr', 'hr-manager', [site.id, canal.id, ring.id]]] as const) {
    const u = await makeUser(`t_e2hi_${id}`, PW, 'user', tenantId);
    for (const s of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: s, permissions: rolePermissions(role, MODULE_KEYS) } });
    if (id === 'keeper') await admin.sitePerson.create({ data: { tenantId, siteId: canal.id, role: 'timekeeper', userId: u.id, name: 'Nasir Keeper', phone: '0300-1234567', fromDate: new Date('2026-01-01') } });
  }
  app = await startApp();
  keeper = await app.signIn('t_e2hi_keeper', PW, { width: 390, height: 800 });
  hr = await app.signIn('t_e2hi_hr', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2HI'); await admin.$disconnect(); });

describe('attendance history and pending submissions in a browser', () => {
  it('HR sees on Home that sheets are overdue, and whom to call', async () => {
    await hr.getByRole('link', { name: /attendance sheets are overdue/ }).click();
    await hr.getByRole('heading', { name: 'Pending Submissions' }).waitFor();
    await hr.getByText('Draft, 3 of 8 marked').waitFor();
    await rowOf(hr, 'Canal Road Site').first().getByRole('link', { name: '0300-1234567' }).waitFor();
    await rowOf(hr, 'Ring Road Site').first().getByText('Nobody named').waitFor();
    await hr.getByRole('combobox', { name: 'State' }).selectOption('all');
    await rowOf(hr, 'Today').first().waitFor();
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    expect(await hr.locator('.table-scroll').evaluate((t) => t.scrollWidth - t.clientWidth)).toBeLessThanOrEqual(1);
    await app.shot(hr, 'hi1-pending');
    await hr.getByRole('link', { name: new RegExp(`^Open Canal Road Site, ${shown(day(-3))}`) }).click();
    await hr.getByRole('listitem', { name: 'Aslam Khan', exact: true }).waitFor();
  });

  it('the days that were entered, filtered, each leading to its sheet', async () => {
    await hr.getByRole('link', { name: 'Attendance History', exact: true }).first().click();
    await rowOf(hr, shown(day(-4))).getByText('Locked').waitFor();
    await app.shot(hr, 'hi2-days');
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await hr.getByRole('combobox', { name: 'State' }).selectOption('draft');
    await hr.getByText('1 sheet', { exact: true }).waitFor();
    await hr.getByRole('combobox', { name: 'State' }).selectOption('late');
    await rowOf(hr, 'Late').nth(1).waitFor();
  });

  it('a month by person, in one grid; a name leads to the person', async () => {
    await hr.getByRole('radio', { name: 'Month', exact: true }).click();
    await hr.getByRole('button', { name: 'Month before' }).click();
    await rowOf(hr, 'Aslam Khan').getByText('H', { exact: true }).first().waitFor();
    await hr.getByText('8 people').waitFor();
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'hi3-month');
    await hr.locator('.table-scroll').evaluate((t) => { t.scrollLeft = t.scrollWidth; });
    await app.shot(hr, 'hi4-month-end');
    const [pdf] = await Promise.all([hr.waitForEvent('download'), hr.getByRole('button', { name: 'PDF' }).click()]);
    if (process.env.E2E_SHOTS) await pdf.saveAs(`${process.env.E2E_SHOTS}/hi-month.pdf`);
    const [file] = await Promise.all([hr.waitForEvent('download'), hr.getByRole('button', { name: 'Excel' }).click()]);
    expect(file.suggestedFilename()).toMatch(/^Attendance, labor, .*\.xlsx$/);
    await hr.emulateMedia({ media: 'print' });
    await app.shot(hr, 'hi5-month-paper');
    if (process.env.E2E_SHOTS) await hr.pdf({ path: `${process.env.E2E_SHOTS}/hi-month-print.pdf`, preferCSSPageSize: true });
    await hr.emulateMedia({ media: 'screen' });
    await hr.getByRole('link', { name: 'Bashir Ahmed' }).click();
    await hr.getByRole('radio', { name: 'Attendance' }).and(hr.locator('[aria-checked="true"]')).waitFor();
    await hr.getByRole('button', { name: 'Month before' }).click();
    await rowOf(hr, shown(`${lastMonth}-01`)).waitFor();
    await app.shot(hr, 'hi6-person');
  });

  it('the timekeeper is told what is still to submit, in both languages', async () => {
    const note = keeper.locator('.register-unsaved');
    await note.getByText('Still to submit:').waitFor();
    await app.shot(keeper, 'hi7-phone-register');
    await keeper.getByRole('radio', { name: 'اردو' }).click();
    await note.getByText('ابھی جمع کرانی ہے:').waitFor();
    expect(await wide(keeper)).toBeLessThanOrEqual(0);
    await app.shot(keeper, 'hi8-phone-urdu');
    await keeper.getByRole('radio', { name: 'English' }).click();
    await note.getByRole('button').first().click(); // the oldest first: the draft
    await keeper.getByRole('button', { name: /present$/i }).first().click();
    await keeper.getByRole('button', { name: 'Submit', exact: true }).click();
    await keeper.getByRole('alertdialog').or(keeper.getByRole('dialog')).getByRole('button', { name: 'Submit' }).click();
    await keeper.getByText('Locked', { exact: true }).waitFor();
    await note.getByRole('button', { name: new RegExp(shown(day(-2))) }).waitFor();
    expect(await note.getByRole('button', { name: new RegExp(shown(day(-3))) }).count()).toBe(0);
  });

  it('works on a phone, for the own site only; dark theme and Classic view', async () => {
    await keeper.goto(`${app.url}/attendance/history`);
    await keeper.getByText('Locked', { exact: true }).nth(1).waitFor();
    expect(await wide(keeper)).toBeLessThanOrEqual(0);
    await app.shot(keeper, 'hi9-phone-days');
    await keeper.goto(`${app.url}/attendance/history?view=month`);
    await keeper.getByRole('button', { name: 'Month before' }).click();
    await rowOf(keeper, 'Aslam Khan').getByText('H', { exact: true }).first().waitFor();
    expect(await wide(keeper)).toBeLessThanOrEqual(0);
    await app.shot(keeper, 'hi10-phone-month');
    await keeper.goto(`${app.url}/attendance/pending`);
    await rowOf(keeper, 'Not entered').first().waitFor();
    expect(await keeper.getByText('Ring Road Site').count()).toBe(0);
    expect(await wide(keeper)).toBeLessThanOrEqual(0);
    await app.shot(keeper, 'hi11-phone-pending');

    await admin.user.update({ where: { loginId: 't_e2hi_hr' }, data: { themeKey: 'dark' } });
    await hr.goto(`${app.url}/attendance/history?view=month`);
    await hr.locator('html[data-theme="dark"]').waitFor({ state: 'attached' });
    await hr.getByRole('button', { name: 'Month before' }).click();
    await rowOf(hr, 'Aslam Khan').getByText('H', { exact: true }).first().waitFor();
    await app.shot(hr, 'hi12-dark');
    await hr.evaluate(() => { document.documentElement.dataset.view = 'classic'; });
    await app.shot(hr, 'hi13-classic');
    expect(app.problems).toEqual([]);
  });
});
