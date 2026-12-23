import { addDays, MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// HR asks for leave for someone; it is on the register at once, fixed for the timekeeper. The balance shows it, HR changes the balance,
// and cancelling the leave takes it off the register again.
const PW = 'Lv#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page, keeper: Page;
let site = '';
// A Monday and Tuesday one or two weeks back, so the register can show them.
let monday = addDays(todayIn('Asia/Karachi'), -8);
while (new Date(`${monday}T00:00:00Z`).getUTCDay() !== 1) monday = addDays(monday, -1);
const tuesday = addDays(monday, 1);
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

beforeAll(async () => {
  const { company } = await makeCompany('T_E2LV', MODULE_KEYS);
  const tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'RAVI', name: 'Ravi Bridge', statusId: status.id } });
  site = (await admin.site.create({ data: { tenantId, code: 'S01', name: 'Ravi Bridge Site', projectId: p.id } })).id;
  const clerk = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  for (const [i, name] of ['Sana Riaz', 'Bilal Ahmed'].entries()) {
    await admin.employee.create({ data: {
      tenantId, number: `S-000${i + 1}`, category: 'staff', name, designationId: clerk.id, joiningDate: new Date('2026-01-01'),
      assignments: { create: [{ siteId: site, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: 60000, setBy: 'Test' }] },
    } });
  }
  for (const [id, role] of [['hr', 'hr-manager'], ['keeper', 'timekeeper']] as const) {
    const u = await makeUser(`t_e2lv_${id}`, PW, 'user', tenantId);
    await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: site, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  app = await startApp();
  hr = await app.signIn('t_e2lv_hr', PW);
  keeper = await app.signIn('t_e2lv_keeper', PW, { width: 390, height: 800 });
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2LV'); await admin.$disconnect(); });

const dialog = () => hr.getByRole('alertdialog').or(hr.getByRole('dialog'));

describe('leave', () => {
  it('HR asks for leave; it counts at once and is on the register', async () => {
    await hr.goto(`${app.url}/leave`);
    await hr.getByText('No leave yet. Press Ask for leave to add some.').waitFor();
    await hr.getByRole('button', { name: 'Ask for leave' }).click();
    await dialog().getByPlaceholder('Name or number').fill('Sana');
    await dialog().getByRole('button', { name: /Sana Riaz/ }).click();
    await dialog().getByLabel('First day').fill(monday);
    await dialog().getByLabel('Last day').fill(tuesday);
    await dialog().getByText('2 days of leave.').waitFor();
    await dialog().getByText(/Paid leave left in the first month, before this leave: 4 days/).waitFor();
    await dialog().getByLabel('Reason').fill('Family wedding');
    await app.shot(hr, 'lv1-ask');
    await dialog().getByRole('button', { name: 'Ask for leave' }).click();
    await hr.getByText('Approved. The leave is on the register.').waitFor();
    const row = hr.getByRole('row', { name: /Sana Riaz/ });
    await row.getByText('Approved').waitFor();
    await row.getByText(`${dmy(monday)} to ${dmy(tuesday)}`).waitFor();
    await app.shot(hr, 'lv2-list');
  });

  it('the timekeeper sees the day of leave, and cannot change it', async () => {
    await keeper.goto(`${app.url}/attendance/daily?site=${site}&date=${monday}&category=staff`);
    const line = keeper.getByRole('listitem', { name: 'Sana Riaz' });
    await line.getByText('On leave. HR can change it.').waitFor();
    expect(await line.getByRole('button', { name: /Present|P$/ }).count()).toBe(0);
    await keeper.getByRole('listitem', { name: 'Bilal Ahmed' }).waitFor();
    await line.scrollIntoViewIfNeeded();
    await app.shot(keeper, 'lv3-register-phone');
  });

  it('the balance shows it, and HR can change the balance', async () => {
    await hr.goto(`${app.url}/leave?tab=balances`);
    await hr.getByLabel('Month', { exact: true }).fill(monday.slice(0, 7));
    const row = hr.getByRole('row', { name: /Sana Riaz/ });
    await expect.poll(() => row.locator('td[data-label="Used"]').textContent()).toBe('2');
    await row.getByRole('button', { name: 'Change' }).click();
    await dialog().locator('input[type="number"]').fill('1');
    await dialog().getByLabel('Reason').fill('Worked on a holiday');
    await dialog().getByRole('button', { name: 'Save' }).click();
    await hr.getByText('Saved. The balance is changed.').waitFor();
    await expect.poll(() => row.locator('td[data-label="Left"]').textContent()).toBe('3');
    await app.shot(hr, 'lv4-balances');
  });

  it('the leave register and the person\'s Leave tab show it', async () => {
    await hr.goto(`${app.url}/leave?tab=register`);
    await hr.getByLabel('From', { exact: true }).fill(monday);
    await hr.getByLabel('To', { exact: true }).fill(tuesday);
    const row = hr.getByRole('row', { name: /Sana Riaz/ });
    await expect.poll(() => row.locator('td[data-label="All paid leave"]').textContent()).toBe('2');
    await hr.getByRole('row', { name: /Total, 1 person/ }).waitFor();
    expect(await hr.getByRole('row', { name: /Bilal Ahmed/ }).count()).toBe(0);
    await app.shot(hr, 'lv5-register');
    await row.getByRole('link', { name: 'Sana Riaz' }).click();
    await hr.getByRole('heading', { name: 'Paid leave, month by month' }).waitFor();
    await hr.getByLabel('Year').selectOption(monday.slice(0, 4));
    const month = new Date(`${monday.slice(0, 7)}-01T00:00:00Z`).toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const line = hr.getByRole('row', { name: new RegExp(`^${month}`) }).first();
    await expect.poll(() => line.locator('td[data-label="Left"]').textContent()).toBe('3');
    await hr.getByRole('row', { name: /Worked on a holiday/ }).waitFor();
    await hr.getByRole('row', { name: /Family wedding/ }).getByText('Approved').waitFor();
    await hr.getByText('No medical leave in this year.').waitFor();
    await app.shot(hr, 'lv6-person-leave');
  });

  it('cancelling approved leave takes it off the register', async () => {
    await hr.goto(`${app.url}/leave`);
    await hr.getByRole('row', { name: /Sana Riaz/ }).getByRole('button', { name: 'Cancel leave' }).click();
    await dialog().getByLabel('Reason').fill('Did not go after all');
    await dialog().getByRole('button', { name: 'Cancel leave' }).click();
    await hr.getByText('Cancelled. The leave is off the register.').waitFor();
    await hr.getByRole('row', { name: /Sana Riaz/ }).getByText('Cancelled').waitFor();
    await keeper.goto(`${app.url}/attendance/daily?site=${site}&date=${monday}&category=staff`);
    await keeper.getByRole('listitem', { name: 'Bilal Ahmed' }).waitFor();
    expect(await keeper.getByText('On leave. HR can change it.').count()).toBe(0);
    expect(app.problems).toEqual([]);
  });
});
