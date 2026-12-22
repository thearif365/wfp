import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// HR makes the labor payroll for 1 to 15 March: one day with nothing entered holds it up; once entered,
// Calculate again clears it; one worker's pay is opened line by line and day by day; the timekeeper cannot open payroll.
const PW = 'Pr#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page, keeper: Page;
let tenantId = '', site = '', present = '', second = '';

const addDay = (d: string, by: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + by); return x.toISOString().slice(0, 10); };
/** Sundays (1, 8, 15 March 2026) are the weekly holiday. */
const WORKDAYS = Array.from({ length: 15 }, (_, i) => addDay('2026-03-01', i)).filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0);

async function mark(employeeId: string, date: string) {
  const at = new Date(`${date}T18:00:00Z`), day0 = new Date(`${date}T00:00:00Z`);
  const where = { tenantId_siteId_date_category: { tenantId, siteId: site, date: day0, category: 'labor' } };
  const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: {
    tenantId, siteId: site, date: day0, category: 'labor', status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at,
  } });
  await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId, statusId: present, hours: 8 } });
}

beforeAll(async () => {
  const { company } = await makeCompany('T_E2PR', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'RAVI', name: 'Ravi Bridge', statusId: status.id } });
  site = (await admin.site.create({ data: { tenantId, code: 'S01', name: 'Ravi Bridge Site', projectId: p.id } })).id;
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  present = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'P' } })).id;
  const worker = async (number: string, name: string, wage: number) => (await admin.employee.create({ data: {
    tenantId, number, category: 'labor', name, designationId: mason.id, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId: site, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: wage, setBy: 'Test' }] },
  } })).id;
  const first = await worker('L-0001', 'Imran Khalid', 1500);
  second = await worker('L-0002', 'Bilal Aslam', 1400);
  for (const d of WORKDAYS) { await mark(first, d); if (d !== '2026-03-10') await mark(second, d); }
  for (const [id, role] of [['hr', 'hr-manager'], ['keeper', 'timekeeper']] as const) {
    const u = await makeUser(`t_e2pr_${id}`, PW, 'user', tenantId);
    await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: site, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  app = await startApp();
  hr = await app.signIn('t_e2pr_hr', PW);
  keeper = await app.signIn('t_e2pr_keeper', PW, { width: 390, height: 800 });
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2PR'); await admin.$disconnect(); });

const dialog = () => hr.getByRole('dialog');

describe('labor payroll', () => {
  it('HR makes the payroll for 1 to 15 March; a day with nothing entered holds it up', async () => {
    await hr.goto(`${app.url}/payroll/labor`);
    await hr.getByText(/No payroll yet/).waitFor();
    await hr.getByRole('button', { name: 'New payroll' }).click();
    await dialog().getByLabel('A day in the pay period').fill('2026-03-10');
    await dialog().getByText('Pay period: 01/03/2026 to 15/03/2026.').waitFor();
    await app.shot(hr, 'pr1-new');
    await dialog().getByRole('button', { name: 'Calculate' }).click();
    await hr.getByRole('heading', { name: /^Payroll LP-S01-/ }).waitFor();
    const held = hr.locator('section.panel').filter({ hasText: 'Holds the payroll up (1)' });
    await held.getByText(/Bilal Aslam/).waitFor();
    await hr.getByRole('row', { name: /Imran Khalid/ }).getByText('18,000.00').first().waitFor();
    await app.shot(hr, 'pr2-held-up');
  });

  it('once the day is entered, Calculate again clears it; one worker\'s pay opens line by line', async () => {
    await mark(second, '2026-03-10');
    await hr.getByRole('button', { name: 'Calculate again' }).click();
    await hr.getByText('Calculated again.').waitFor();
    await expect(hr.getByText(/Holds the payroll up/).count()).resolves.toBe(0);
    await hr.getByRole('row', { name: /Bilal Aslam/ }).getByText('16,800.00').first().waitFor();
    await hr.getByRole('button', { name: 'Bilal Aslam' }).click();
    await dialog().getByRole('cell', { name: 'Days worked' }).waitFor();
    await dialog().getByRole('heading', { name: 'Day by day' }).waitFor();
    await dialog().getByText('Weekly holiday').first().waitFor();
    await app.shot(hr, 'pr3-breakdown');
    await dialog().getByRole('button', { name: 'Close', exact: true }).last().click();
  });

  it('the list shows it; the timekeeper cannot open payroll', async () => {
    await hr.goto(`${app.url}/payroll/labor`);
    const row = hr.getByRole('row', { name: /LP-S01-/ });
    await row.getByText('Calculated').waitFor();
    await row.getByText('34,800.00').first().waitFor();
    await app.shot(hr, 'pr4-list');
    await keeper.goto(`${app.url}/payroll/labor`);
    await keeper.waitForURL((u) => !u.pathname.startsWith('/payroll'));
  });

  it('HR deletes it before approval', async () => {
    await hr.getByRole('row', { name: /LP-S01-/ }).getByRole('link').click();
    await hr.getByRole('button', { name: 'Delete' }).click();
    await hr.getByRole('alertdialog').or(hr.getByRole('dialog')).getByRole('button', { name: 'Delete', exact: true }).click();
    await hr.getByText('Payroll deleted.').waitFor();
    await hr.getByText(/No payroll yet/).waitFor();
  });
});
