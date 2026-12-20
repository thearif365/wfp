import { addDays, MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { withContext } from '../src/db/prisma';
import { sweepCompany } from '../src/modules/notifications/notifications.service';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// The bell: what is overdue, a correction asked and decided, the Notifications page and the switches on the profile.
const PW = 'Nb#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let keeper: Page, hr: Page;
let tenantId = '', canal = '', worker = '', present = '';
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);
const shown = (iso: string) => iso.split('-').reverse().join('/');
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const sweep = () => withContext({ userId: '00000000-0000-0000-0000-000000000000', tenantId }, (tx) => sweepCompany(tx, tenantId));
const bell = (p: Page) => p.getByRole('button', { name: /^Notifications/ });

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2NB', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  await admin.site.update({ where: { id: site.id }, data: { isActive: false } });
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id } });
  canal = (await admin.site.create({ data: { tenantId, code: 'S01', name: 'Canal Road Site', projectId: p.id } })).id;
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  present = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'P' } })).id;
  worker = (await admin.employee.create({ data: { tenantId, number: 'L-0001', category: 'labor', name: 'Aslam Khan', designationId: mason.id, joiningDate: new Date('2026-01-01'), assignments: { create: [{ siteId: canal, fromDate: new Date('2026-01-01') }] } } })).id;
  // Every day is overdue from its own midnight, and every weekday is a working day: the same result whenever the test runs.
  for (const [key, value] of [['attendance.deadline', { days: 0, time: '00:00' }], ['week.holidays', { days: [] }]] as const) {
    await admin.rule.create({ data: { tenantId, key, value, before: {}, fromDate: new Date('2020-01-01'), status: 'active', reason: 'x', createdBy: 'Test', createdById: tenantId } });
  }
  const users: Record<string, string> = {};
  for (const [id, role] of [['keeper', 'timekeeper'], ['hr', 'hr-manager']] as const) {
    const u = await makeUser(`t_e2nb_${id}`, PW, 'user', tenantId);
    users[id] = u.id;
    await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: canal, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  await admin.sitePerson.create({ data: { tenantId, siteId: canal, role: 'timekeeper', userId: users.keeper, name: 'Nasir Keeper', fromDate: new Date('2026-01-01') } });
  // Entered until two days ago; yesterday and today are missing.
  for (const back of [-4, -3, -2]) {
    const at = new Date(Date.now() - 3_600_000), date = new Date(day(back));
    const d = await admin.attendanceDay.create({ data: { tenantId, siteId: canal, date, category: 'labor', status: 'submitted', submittedBy: 'Test t_e2nb_keeper', submittedById: users.keeper!, submittedAt: at, lockedAt: at } });
    await admin.attendanceEntry.create({ data: { tenantId, dayId: d.id, date, employeeId: worker, statusId: present, hours: 8 } });
  }
  expect((await sweep()).made).toBe(4); // two days, two people
  app = await startApp();
  keeper = await app.signIn('t_e2nb_keeper', PW, { width: 390, height: 800 });
  hr = await app.signIn('t_e2nb_hr', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2NB'); await admin.$disconnect(); });

describe('notifications in a browser', () => {
  it('HR sees the overdue days under the bell, and one opens the sheet', async () => {
    await bell(hr).and(hr.locator('[aria-label="Notifications, 2 unread"]')).waitFor();
    await bell(hr).click();
    const panel = hr.getByRole('dialog', { name: 'Notifications' });
    await panel.getByText(`Canal Road Site, labor, ${shown(day(-1))}: not submitted yet.`, { exact: false }).waitFor();
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'nb1-bell');
    await panel.getByRole('button', { name: new RegExp(shown(day(-1))) }).click();
    await hr.waitForURL(/attendance\/daily\?site=/);
    await hr.locator('[aria-label="Notifications, 1 unread"]').waitFor();
  });

  it('the timekeeper on a phone, in English and Urdu; a correction asked reaches HR, and the answer comes back', async () => {
    await keeper.locator('[aria-label="Notifications, 2 unread"]').waitFor();
    await bell(keeper).click();
    const panel = keeper.getByRole('dialog', { name: 'Notifications' });
    await panel.getByText('Attendance sheet overdue').first().waitFor();
    expect(await wide(keeper)).toBeLessThanOrEqual(0);
    await app.shot(keeper, 'nb2-phone-bell');
    await keeper.evaluate(() => localStorage.setItem('wfp.register.language', 'ur'));
    await keeper.reload();
    await bell(keeper).click();
    await panel.getByText('حاضری شیٹ کا وقت گزر گیا').first().waitFor();
    expect(await wide(keeper)).toBeLessThanOrEqual(0);
    await app.shot(keeper, 'nb3-phone-urdu');
    await keeper.evaluate(() => localStorage.setItem('wfp.register.language', 'en'));

    // Asked through the API the screen uses: the corrections pages have their own browser test.
    const asked = await keeper.evaluate(async ({ siteId, date, employeeId, statusId }) => {
      const r = await fetch('/api/v1/attendance/corrections', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('wfp.token')}` },
        body: JSON.stringify({ siteId, date, category: 'labor', employeeId, statusId, hours: 4, reason: 'Left at noon' }) });
      return r.status;
    }, { siteId: canal, date: day(-3), employeeId: worker, statusId: (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'HD' } })).id });
    expect(asked).toBe(201);
    await hr.reload();
    await hr.locator('[aria-label="Notifications, 2 unread"]').waitFor();
    await bell(hr).click();
    await hr.getByRole('dialog', { name: 'Notifications' }).getByRole('button', { name: /Correction asked/ }).click();
    await hr.waitForURL(/attendance\/corrections\?status=pending/);
    await hr.getByRole('row').filter({ hasText: 'Aslam Khan' }).getByRole('button', { name: 'Approve' }).click();
    await hr.getByRole('alertdialog').or(hr.getByRole('dialog')).getByRole('button', { name: 'Approve' }).click();
    await expect.poll(async () => (await admin.attendanceCorrection.findFirstOrThrow({ where: { tenantId } })).status).toBe('approved');
    await keeper.reload();
    await keeper.locator('[aria-label="Notifications, 3 unread"]').waitFor();
  });

  it('the Notifications page: filter, mark read, print; and the switches on the profile', async () => {
    await keeper.goto(`${app.url}/notifications`);
    await keeper.getByText('Correction approved').waitFor();
    expect(await wide(keeper)).toBeLessThanOrEqual(0);
    await app.shot(keeper, 'nb4-phone-page');
    await hr.goto(`${app.url}/notifications`);
    await hr.getByText('1 unread').waitFor();
    await app.shot(hr, 'nb5-page');
    await hr.getByRole('button', { name: 'Mark all read' }).click();
    await hr.getByText('All read').waitFor();
    await hr.getByRole('radio', { name: 'Unread' }).click();
    await hr.getByText('Nothing unread.').waitFor();
    await hr.getByRole('radio', { name: 'All' }).click();
    await hr.getByPlaceholder('Filter this list').fill('correction');
    await hr.getByText('1 notification', { exact: true }).waitFor();
    await hr.getByPlaceholder('Filter this list').fill('');

    await hr.getByRole('link', { name: 'Choose what you get' }).click();
    await hr.waitForURL(/profile#notifications/);
    await hr.getByRole('switch', { name: 'Attendance sheet overdue' }).click();
    await expect.poll(async () => (await admin.user.findFirstOrThrow({ where: { loginId: 't_e2nb_hr' } })).notificationsOff).toEqual(['attendance.overdue']);
    await hr.getByRole('switch', { name: 'Attendance sheet overdue', checked: false }).waitFor();
    await app.shot(hr, 'nb6-profile');
    // The next round tells the timekeeper only: yesterday and today.
    await admin.notification.deleteMany({ where: { tenantId } });
    expect((await sweep()).made).toBe(2);
  });

  it('dark theme and Classic view', async () => {
    await admin.notification.create({ data: { tenantId, userId: (await admin.user.findFirstOrThrow({ where: { loginId: 't_e2nb_hr' } })).id, kind: 'correction.asked', siteId: canal, link: '/attendance/corrections', data: { site: 'Canal Road Site', date: day(-3), category: 'labor', employee: 'Aslam Khan', by: 'Nasir Keeper' } } });
    await admin.user.update({ where: { loginId: 't_e2nb_hr' }, data: { themeKey: 'dark' } });
    await hr.goto(`${app.url}/`);
    await hr.locator('html[data-theme="dark"]').waitFor({ state: 'attached' });
    await bell(hr).click();
    await hr.getByRole('dialog', { name: 'Notifications' }).getByText('Correction asked').first().waitFor();
    await app.shot(hr, 'nb7-dark');
    await hr.evaluate(() => { document.documentElement.dataset.view = 'classic'; });
    await app.shot(hr, 'nb8-classic');
    expect(app.problems).toEqual([]);
  });
});
