import { MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// A timekeeper's phone loses the internet: the app still opens, the day is entered and submitted, and it is sent once the signal is back.
// HR changed one worker meanwhile: that line goes to HR as a correction request.
const PW = 'Et#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let keeper: Page, hr: Page;
let tenantId = '', canal = '';
const S: Record<string, string> = {};
const people: Record<string, string> = {};
const today = todayIn('Asia/Karachi');
const line = (p: Page, name: string) => p.getByRole('listitem', { name, exact: true });
/** No signal. The browser's own switch does not stop every request of a page the service worker looks after, so the API is cut off too. */
async function offline(p: Page, off: boolean) {
  await p.context().setOffline(off);
  if (off) await p.context().route('**/api/v1/**', (r) => r.abort('internetdisconnected'));
  else await p.context().unroute('**/api/v1/**');
}

beforeAll(async () => {
  const { company } = await makeCompany('T_E2OF', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  await admin.rule.create({ data: { tenantId, key: 'week.holidays', value: { days: [] }, before: { days: [0] }, fromDate: new Date('2020-01-01'), status: 'active', reason: 'Test', createdBy: 'Test', createdById: tenantId } });
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id } });
  canal = (await admin.site.create({ data: { tenantId, code: 'S01', name: 'Canal Road Site', projectId: p.id } })).id;
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  for (const [i, name] of ['Aslam Khan', 'Bashir Ahmed', 'Danish Ali'].entries()) {
    people[name] = (await admin.employee.create({ data: {
      tenantId, number: `L-000${i + 1}`, category: 'labor', name, designationId: mason.id, joiningDate: new Date('2026-01-01'),
      assignments: { create: [{ siteId: canal, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: 1500, setBy: 'Test' }] },
    } })).id;
  }
  const clerk = await admin.listItem.findFirst({ where: { tenantId, kind: 'designation' }, orderBy: { code: 'asc' } });
  await admin.employee.create({ data: {
    tenantId, number: 'S-0001', category: 'staff', name: 'Zahid Iqbal', designationId: clerk!.id, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId: canal, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: 60000, setBy: 'Test' }] },
  } });
  for (const [id, role] of [['keeper', 'timekeeper'], ['hr', 'hr-manager']] as const) {
    const u = await makeUser(`t_e2of_${id}`, PW, 'user', tenantId);
    await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: canal, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  app = await startApp();
  keeper = await app.signIn('t_e2of_keeper', PW, { width: 390, height: 800 });
  hr = await app.signIn('t_e2of_hr', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2OF'); await admin.$disconnect(); });

describe('attendance without internet', () => {
  it('the phone keeps the app and the open days, then opens without internet', async () => {
    await line(keeper, 'Aslam Khan').waitFor();
    // The app is kept by the browser, and the day by the app.
    await keeper.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await Promise.all([keeper.waitForResponse((r) => r.url().endsWith('/api/v1/attendance/offline') && r.request().method() === 'GET'), keeper.reload()]);
    await line(keeper, 'Aslam Khan').waitFor();
    await keeper.waitForTimeout(300); // the kept copy is written
    await offline(keeper, true);
    await keeper.reload();
    await keeper.getByText(/No internet\. This is the attendance the phone kept at/).waitFor();
    await line(keeper, 'Danish Ali').waitFor();
    expect(await keeper.getByText('1,500').count()).toBe(0);
    await app.shot(keeper, 'of1-phone-offline');
  });

  it('is entered and submitted on the phone, and shows what is not sent yet', async () => {
    await keeper.getByRole('button', { name: 'All present', exact: true }).click();
    await line(keeper, 'Bashir Ahmed').getByRole('button', { name: 'Absent' }).click();
    await keeper.getByRole('button', { name: 'Submit', exact: true }).click();
    await keeper.getByRole('alertdialog').or(keeper.getByRole('dialog')).getByRole('button', { name: 'Submit' }).click();
    await keeper.getByText('Submitted on this phone. It is sent when there is a signal.').waitFor();
    await keeper.getByText('1 sheet is not sent yet.').waitFor();
    expect(await keeper.getByText('Not sent yet', { exact: true }).count()).toBe(3);
    await keeper.getByText('Submitted on this phone', { exact: true }).first().waitFor();
    // Still kept after the phone closes the app.
    await keeper.reload();
    await keeper.getByText('1 sheet is not sent yet.').waitFor();
    expect(await line(keeper, 'Bashir Ahmed').getByRole('button', { name: 'Absent' }).getAttribute('aria-pressed')).toBe('true');
    await app.shot(keeper, 'of2-phone-waiting');
    // In Urdu too, right to left.
    await keeper.getByRole('radio', { name: 'اردو' }).click();
    await keeper.getByText(/انٹرنیٹ نہیں ہے۔ یہ وہ حاضری ہے/).waitFor();
    await app.shot(keeper, 'of3-phone-waiting-urdu');
    await keeper.getByRole('radio', { name: 'English' }).click();
  });

  it('back online: sent once; the line HR changed meanwhile goes to HR as a correction request', async () => {
    // HR marks Aslam Khan as on half day at the office, while the phone has no signal.
    expect(await admin.attendanceEntry.count({ where: { tenantId } })).toBe(0);
    await hr.goto(`${app.url}/attendance/daily?site=${canal}&date=${today}`);
    await line(hr, 'Aslam Khan').getByRole('button', { name: 'Half day' }).click();
    await hr.getByRole('button', { name: 'Save draft' }).click();
    await hr.getByText('Saved.').waitFor();

    app.problems.length = 0; // requests that could not go out while offline
    await offline(keeper, false);
    await keeper.getByText(/Aslam Khan: sent to HR as a correction request\./).waitFor({ timeout: 15_000 });
    await keeper.getByText(/^Sent: Canal Road Site/).waitFor();
    expect(await keeper.getByText('Not sent yet', { exact: true }).count()).toBe(0);
    await keeper.getByText('Locked', { exact: true }).first().waitFor();
    await app.shot(keeper, 'of4-phone-sent');
    await keeper.getByRole('button', { name: 'OK' }).click();
    await expect.poll(() => keeper.getByText(/sent to HR as a correction request/).count()).toBe(0);

    const marks = await admin.attendanceEntry.findMany({ where: { tenantId }, include: { status: true, employee: true }, orderBy: { employee: { number: 'asc' } } });
    expect(marks.map((m) => `${m.employee.name} ${m.status.code}`)).toEqual(['Aslam Khan HD', 'Bashir Ahmed A', 'Danish Ali P']);
    expect(await admin.offlineSend.count({ where: { tenantId } })).toBe(1);

    await hr.goto(`${app.url}/attendance/corrections`);
    await hr.getByText(/from a phone without internet/).waitFor();
    await app.shot(hr, 'of5-hr-correction');
  });

  it('signing out with marks not sent: asked first; they wait, and go after the same person signs in again', async () => {
    await offline(keeper, true);
    await keeper.goto(`${app.url}/attendance/daily?site=${canal}&date=${today}&category=staff`);
    await keeper.getByText(/No internet\. This is the attendance the phone kept at/).waitFor();
    await line(keeper, 'Zahid Iqbal').getByRole('button', { name: 'Present' }).click();
    await keeper.getByRole('button', { name: 'Save draft' }).click();
    await keeper.getByText('Saved on this phone. It is sent when there is a signal.').waitFor();
    await keeper.getByRole('button', { name: 'Open menu' }).click();
    await keeper.getByRole('button', { name: /t_e2of_keeper/ }).click();
    await keeper.getByRole('button', { name: 'Sign out' }).click();
    const ask = keeper.getByRole('alertdialog').or(keeper.getByRole('dialog'));
    await ask.getByText(/1 sheet is not sent yet\. If you sign out now, the marks stay on this phone/).waitFor();
    await app.shot(keeper, 'of6-phone-sign-out');
    await ask.getByRole('button', { name: 'Sign out' }).click();
    await keeper.getByLabel('User ID').waitFor();
    await keeper.getByText('Marks not sent yet wait on this phone for Test t_e2of_keeper. Sign in as them, where there is a signal, to send them.').waitFor();
    await app.shot(keeper, 'of7-phone-sign-in-waits');
    // Nothing of the person is left on the phone but the marks.
    const kept = await keeper.evaluate(() => new Promise<string[]>((resolve) => {
      const r = indexedDB.open('wfp-offline', 1);
      r.onsuccess = () => { const k = r.result.transaction('kv').objectStore('kv').getAllKeys(); k.onsuccess = () => resolve((k.result as string[]).map((x) => x.split(':')[0]!)); };
    }));
    expect([...new Set(kept)]).toEqual(['out']);

    app.problems.length = 0;
    await offline(keeper, false);
    await keeper.getByPlaceholder(/User ID/).fill('t_e2of_keeper');
    await keeper.getByPlaceholder(/Password/).fill(PW);
    await keeper.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect.poll(() => admin.attendanceEntry.count({ where: { tenantId, employee: { name: 'Zahid Iqbal' } } }), { timeout: 15_000 }).toBe(1);
    expect(await keeper.getByText(/wait on this phone/).count()).toBe(0);
  });
});
