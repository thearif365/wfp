import { addDays, MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// The timekeeper reports medical leave from the phone with a photo of the certificate; HR is told, comments and approves;
// the days are on the register, fixed for the timekeeper; the timekeeper sees the decision, also in Urdu.
const PW = 'Md#12345';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page, keeper: Page;
let site = '';
let monday = addDays(todayIn('Asia/Karachi'), -8);
while (new Date(`${monday}T00:00:00Z`).getUTCDay() !== 1) monday = addDays(monday, -1);
const tuesday = addDays(monday, 1);

beforeAll(async () => {
  const { company } = await makeCompany('T_E2MD', MODULE_KEYS);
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
    const u = await makeUser(`t_e2md_${id}`, PW, 'user', tenantId);
    await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: site, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  app = await startApp();
  hr = await app.signIn('t_e2md_hr', PW);
  keeper = await app.signIn('t_e2md_keeper', PW, { width: 390, height: 800 });
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2MD'); await admin.$disconnect(); });

const dialog = () => hr.getByRole('alertdialog').or(hr.getByRole('dialog'));

describe('medical leave', () => {
  it('the timekeeper reports it from the phone, with a photo of the certificate', async () => {
    await keeper.goto(`${app.url}/medical-leave`);
    await keeper.getByText('Nothing reported yet.').waitFor();
    await keeper.getByRole('button', { name: 'Report medical leave' }).click();
    await keeper.getByLabel('Find a name or number').fill('Sana');
    await keeper.getByRole('button', { name: /Sana Riaz/ }).click();
    await keeper.getByLabel('First day').fill(monday);
    await keeper.getByLabel('Last day').fill(tuesday);
    await keeper.getByLabel('What is wrong? What did the doctor say?').fill('Fever. The doctor says two days of rest.');
    await keeper.locator('form input[type="file"]').setInputFiles({ name: 'certificate.png', mimeType: 'image/png', buffer: PNG });
    await keeper.getByText('2 days of medical leave.').waitFor();
    await app.shot(keeper, 'md1-report-phone');
    await keeper.getByRole('button', { name: 'Send to HR' }).click();
    await keeper.getByText('Sent to HR.').waitFor();
    const card = keeper.getByRole('listitem').filter({ hasText: 'Sana Riaz' });
    await card.getByText('Waiting').waitFor();
    await card.getByText('Certificate: Added').waitFor();
  });

  it('HR is told, comments and approves; it is on the register', async () => {
    await hr.goto(`${app.url}/notifications`);
    await hr.getByText('Medical leave waits for you').waitFor();
    await hr.goto(`${app.url}/medical-leave`);
    const row = hr.getByRole('row', { name: /Sana Riaz/ });
    await row.getByText('Waiting').waitFor();
    await row.getByRole('button', { name: /^Photo/ }).waitFor();
    await row.getByRole('button', { name: 'Comment' }).click();
    await dialog().getByLabel('Comment').fill('Get well soon');
    await dialog().getByRole('button', { name: 'Save comment' }).click();
    await hr.getByText('Comment saved. Whoever reported it is told.').waitFor();
    await row.getByRole('button', { name: 'Approve' }).click();
    await hr.getByRole('alertdialog').getByRole('button', { name: 'Approve' }).click();
    await hr.getByText(/^Approved. The medical leave is on the register./).waitFor();
    await row.getByText('Approved').waitFor();
    await app.shot(hr, 'md2-list');
  });

  it('the timekeeper sees it on the register, fixed, and the decision on the phone, in Urdu too', async () => {
    await keeper.goto(`${app.url}/attendance/daily?site=${site}&date=${monday}&category=staff`);
    const line = keeper.getByRole('listitem', { name: 'Sana Riaz' });
    await line.getByText('On medical leave. HR can change it.').waitFor();
    await line.scrollIntoViewIfNeeded();
    await app.shot(keeper, 'md3-register-phone');
    await keeper.goto(`${app.url}/medical-leave`);
    const card = keeper.getByRole('listitem').filter({ hasText: 'Sana Riaz' });
    await card.getByText('Approved').waitFor();
    await card.getByText('Get well soon').waitFor();
    await keeper.getByRole('radio', { name: 'اردو' }).click();
    await keeper.getByRole('heading', { name: 'بیماری کی چھٹی' }).waitFor();
    await keeper.getByRole('listitem').filter({ hasText: 'Sana Riaz' }).getByText('منظور').waitFor();
    await app.shot(keeper, 'md4-urdu-phone');
    await keeper.getByRole('radio', { name: 'English' }).click();
  });

  it('the medical leave register counts the days', async () => {
    await hr.goto(`${app.url}/medical-leave?tab=register`);
    await hr.getByLabel('From', { exact: true }).fill(monday);
    await hr.getByLabel('To', { exact: true }).fill(tuesday);
    const row = hr.getByRole('row', { name: /Sana Riaz/ });
    await expect.poll(() => row.locator('td[data-label="Days"]').textContent()).toBe('2');
    await hr.getByRole('row', { name: /Total, 1 person/ }).waitFor();
    await app.shot(hr, 'md5-register');
    expect(app.problems).toEqual([]);
  });
});
