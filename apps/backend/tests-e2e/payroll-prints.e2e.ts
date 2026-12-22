import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { afterAll, beforeAll, describe, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// The prints of a finalized labor payroll: the wage register with a box to sign, the wage slips in English and Urdu with their numbers,
// the payment register with how each worker is paid; then Payroll History and its summary by site.
const PW = 'Pq#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page, phone: Page;
let tenantId = '', site = '', present = '', runUrl = '';

const addDay = (d: string, by: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + by); return x.toISOString().slice(0, 10); };
const WORKDAYS = Array.from({ length: 15 }, (_, i) => addDay('2026-03-01', i)).filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0);

beforeAll(async () => {
  const { company } = await makeCompany('T_E2PP', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'RAVI', name: 'Ravi Bridge', statusId: status.id } });
  site = (await admin.site.create({ data: { tenantId, code: 'S01', name: 'Ravi Bridge Site', projectId: p.id } })).id;
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  const bank = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'payment_method' } });
  present = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'P' } })).id;
  const people = [['L-0001', 'Imran Khalid', 'Khalid Mehmood', 1500, '3520212345671'], ['L-0002', 'Bilal Aslam', 'Aslam Pervaiz', 1400, null], ['L-0003', 'Asif Nawaz', 'Nawaz Ali', 1300, null]] as const;
  for (const [number, name, fatherName, wage, cnic] of people) {
    const id = (await admin.employee.create({ data: {
      tenantId, number, category: 'labor', name, fatherName, cnic, designationId: mason.id, joiningDate: new Date('2026-01-01'),
      paymentMethodId: bank.id, bankName: number === 'L-0001' ? 'Meezan Bank' : null, accountNumber: number === 'L-0001' ? '0123-4567' : null,
      assignments: { create: [{ siteId: site, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: wage, setBy: 'Test' }] },
    } })).id;
    for (const date of WORKDAYS) {
      const at = new Date(`${date}T18:00:00Z`), day0 = new Date(`${date}T00:00:00Z`);
      const where = { tenantId_siteId_date_category: { tenantId, siteId: site, date: day0, category: 'labor' } };
      const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId: site, date: day0, category: 'labor', status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
      await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId: id, statusId: present, hours: 8 } });
    }
  }
  const u = await makeUser('t_e2pp_hr', PW, 'user', tenantId);
  await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: site, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  app = await startApp();
  hr = await app.signIn('t_e2pp_hr', PW);
  phone = await app.signIn('t_e2pp_hr', PW, { width: 390, height: 800 });
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2PP'); await admin.$disconnect(); });

const box = (p: Page) => p.getByRole('alertdialog').or(p.getByRole('dialog'));

describe('payroll prints', () => {
  it('a finalized payroll is printed as a wage register with a box to sign', async () => {
    await hr.goto(`${app.url}/payroll/labor`);
    await hr.getByRole('button', { name: 'New payroll' }).click();
    await hr.getByRole('dialog').getByLabel('A day in the pay period').fill('2026-03-10');
    await hr.getByRole('dialog').getByRole('button', { name: 'Calculate' }).click();
    await hr.getByRole('heading', { name: /^Payroll LP-S01-/ }).waitFor();
    runUrl = hr.url();
    await hr.getByRole('button', { name: 'Send for approval' }).click();
    await hr.getByText('Sent for approval.').waitFor();
    await hr.getByRole('button', { name: 'Approve' }).click();
    await hr.getByText('Payroll approved.').waitFor();
    await hr.getByRole('button', { name: 'Finalize' }).click();
    await box(hr).getByRole('button', { name: 'Finalize', exact: true }).click();
    await hr.getByText('Payroll finalized.').waitFor();
    await hr.getByRole('link', { name: 'Wage register' }).click();
    await hr.getByRole('heading', { name: /^Wage register LP-S01-/ }).waitFor();
    await hr.getByRole('columnheader', { name: 'Signature or thumb' }).waitFor();
    await hr.getByText('Total, 3 workers').waitFor();
    await hr.getByText('50,400.00').first().waitFor();
    await app.shot(hr, 'pp1-wage-register');
  });

  it('wage slips have a number, English and Urdu, and print two to a page', async () => {
    await hr.getByRole('link', { name: 'Wage slips' }).click();
    const slip = hr.getByRole('article', { name: /Imran Khalid/ });
    await slip.getByText('WS-S01-25-00001').waitFor();
    await slip.getByText('اجرت کی پرچی').waitFor();
    await slip.getByText('Khalid Mehmood').waitFor();
    await slip.getByText('35202-1234567-1').waitFor();
    await slip.getByText('کام کے دن').waitFor();
    await app.shot(hr, 'pp2-wage-slips');
    await hr.emulateMedia({ media: 'print' });
    await app.shot(hr, 'pp3-wage-slips-paper');
    await hr.emulateMedia({ media: 'screen' });
  });

  it('the payment register shows how each worker is paid, and when it is marked', async () => {
    await hr.getByRole('link', { name: 'Payment register' }).click();
    await hr.getByRole('row', { name: /Imran Khalid/ }).getByText('0123-4567').waitFor();
    await hr.getByText(/paid 0\.00, not yet 50,400\.00/).waitFor();
    await hr.goto(runUrl);
    await hr.getByRole('button', { name: 'All paid' }).click();
    await box(hr).getByRole('button', { name: 'All paid', exact: true }).click();
    await hr.getByText('All marked paid.').waitFor();
    await hr.getByRole('link', { name: 'Payment register' }).click();
    await hr.getByText(/paid 50,400\.00, not yet 0\.00/).waitFor();
    await app.shot(hr, 'pp4-payment-register');
  });

  it('one worker\'s slip opens from their pay', async () => {
    await hr.goto(runUrl);
    await hr.getByRole('button', { name: 'Bilal Aslam' }).click();
    await hr.getByRole('dialog').getByRole('link', { name: 'Wage slip' }).click();
    await hr.getByRole('article', { name: /Bilal Aslam/ }).waitFor();
    await hr.waitForFunction(() => document.querySelectorAll('article.slip').length === 1);
  });

  it('Payroll History lists it, and By site sums it per site; on a phone too', async () => {
    await hr.goto(`${app.url}/payroll/history`);
    await hr.getByLabel('From', { exact: true }).fill('2026-03-01');
    await hr.getByLabel('To', { exact: true }).fill('2026-03-31');
    await hr.getByRole('row', { name: /LP-S01-/ }).getByText('Paid').waitFor();
    await app.shot(hr, 'pp5-history');
    await hr.getByRole('radio', { name: 'By site' }).click();
    await hr.getByRole('row', { name: /Ravi Bridge Site/ }).getByText('50,400.00').first().waitFor();
    await hr.getByText('From 1 finalized payroll').waitFor();
    await app.shot(hr, 'pp6-by-site');
    await phone.goto(`${app.url}/payroll/history?tab=sites`);
    await phone.getByLabel('From', { exact: true }).fill('2026-03-01');
    await phone.getByText('Ravi Bridge Site').first().waitFor();
    await app.shot(phone, 'pp7-by-site-phone');
  });
});
