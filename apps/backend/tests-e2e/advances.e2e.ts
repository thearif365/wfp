import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// HR sets a worker's food allowance on their page, gives an advance in parts, takes some back in cash,
// and adds a one-off amount; the timekeeper sees none of it.
const PW = 'Ad#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page, keeper: Page;
let worker = '';

beforeAll(async () => {
  const { company } = await makeCompany('T_E2AD', MODULE_KEYS);
  const tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'RAVI', name: 'Ravi Bridge', statusId: status.id } });
  const site = (await admin.site.create({ data: { tenantId, code: 'S01', name: 'Ravi Bridge Site', projectId: p.id } })).id;
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  worker = (await admin.employee.create({ data: {
    tenantId, number: 'L-0001', category: 'labor', name: 'Imran Khalid', designationId: mason.id, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId: site, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: 1500, setBy: 'Test' }] },
  } })).id;
  for (const [id, role] of [['hr', 'hr-manager'], ['keeper', 'timekeeper']] as const) {
    const u = await makeUser(`t_e2ad_${id}`, PW, 'user', tenantId);
    await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: site, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  app = await startApp();
  hr = await app.signIn('t_e2ad_hr', PW);
  keeper = await app.signIn('t_e2ad_keeper', PW, { width: 390, height: 800 });
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2AD'); await admin.$disconnect(); });

const dialog = () => hr.getByRole('dialog');

describe('allowances, advances and one-off amounts', () => {
  it('HR sets a food allowance for every day paid on the worker\'s page', async () => {
    await hr.goto(`${app.url}/employees/person/${worker}`);
    const panel = hr.locator('section.panel').filter({ hasText: 'Allowances and deductions' });
    await panel.getByText(/^None\./).waitFor();
    await panel.getByRole('button', { name: 'Add' }).click();
    await dialog().getByLabel('What').selectOption({ label: 'Food allowance (allowance)' });
    await dialog().getByLabel('Amount').fill('150');
    await dialog().getByRole('button', { name: 'Save' }).click();
    await hr.getByText('Saved.', { exact: true }).waitFor();
    await panel.getByRole('row', { name: /Food allowance/ }).getByText('a day paid').waitFor();
    await app.shot(hr, 'ad1-person-allowance');
  });

  it('HR gives an advance in parts and takes some back in cash', async () => {
    await hr.goto(`${app.url}/payroll/advances`);
    await hr.getByText(/No advance/).waitFor();
    await hr.getByRole('button', { name: 'Give an advance' }).click();
    await dialog().getByLabel('Person').fill('Imran');
    await dialog().getByRole('button', { name: /Imran Khalid/ }).click();
    await dialog().getByLabel('Amount', { exact: true }).fill('9000');
    await dialog().getByRole('radio', { name: 'In equal parts' }).click();
    await dialog().getByLabel('Parts').fill('3');
    await dialog().getByText(/About 3,000\.00 each payroll\./).waitFor();
    await dialog().getByLabel('Paid by').selectOption({ label: 'Cash' });
    await dialog().getByLabel('Reason').fill('Family wedding');
    await app.shot(hr, 'ad2-give');
    await dialog().getByRole('button', { name: 'Give advance' }).click();
    await hr.getByText('Saved. Payroll takes it back as planned.').waitFor();
    const row = hr.getByRole('row', { name: /Imran Khalid/ });
    await row.getByText('In 3 parts').waitFor();
    await row.getByText('Being recovered').waitFor();

    await row.getByRole('button', { name: 'Paid back' }).click();
    await dialog().getByLabel('Amount').fill('2000');
    await dialog().getByRole('button', { name: 'Save' }).click();
    await hr.getByText('Saved. Payroll takes only what is left.').waitFor();
    await row.getByText('7,000.00').waitFor();
    await hr.getByText('Still owing').waitFor();
    await app.shot(hr, 'ad3-list');

    await row.getByRole('button', { name: /^AD-/ }).click();
    await dialog().getByText(/Paid back, /).waitFor();
    await app.shot(hr, 'ad4-details');
    await dialog().getByRole('button', { name: 'Close', exact: true }).last().click();
  });

  it('HR adds a one-off amount; the worker\'s page shows it with the advance', async () => {
    await hr.goto(`${app.url}/payroll/advances?tab=one-off`);
    await hr.getByText('Nothing waits for a payroll.').waitFor();
    await hr.getByRole('button', { name: 'Add a one-off amount' }).click();
    await dialog().getByLabel('Person').fill('Imran');
    await dialog().getByRole('button', { name: /Imran Khalid/ }).click();
    await dialog().getByRole('radio', { name: 'Taken from them' }).click();
    await dialog().getByLabel('Item').selectOption({ label: 'Tools and safety gear' });
    await dialog().getByLabel('Amount').fill('800');
    await dialog().getByLabel('Reason').fill('Lost helmet');
    await dialog().getByRole('button', { name: 'Add' }).click();
    await app.shot(hr, 'ad5-one-off');
    await hr.getByText('Saved. The payroll of that day takes it.').waitFor();
    await hr.getByRole('row', { name: /Imran Khalid/ }).getByText('Lost helmet').waitFor();

    await hr.goto(`${app.url}/employees/person/${worker}`);
    const panel = hr.locator('section.panel').filter({ hasText: 'Advances and one-off amounts' });
    await panel.getByText('Lost helmet').waitFor();
    await panel.getByRole('link', { name: /^AD-/ }).click();
    await hr.waitForURL(/\/payroll\/advances/);
    await dialog().getByText(/Came back: 2,000\.00/).waitFor();
  });

  it('the timekeeper sees none of it', async () => {
    await keeper.goto(`${app.url}/payroll/advances`);
    await keeper.waitForURL((u) => !u.pathname.startsWith('/payroll'));
    expect(await keeper.getByRole('button', { name: 'Give an advance' }).count()).toBe(0);
  });
});
