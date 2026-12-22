import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// Staff Payroll as HR uses it: a new payroll for a salary month, the salary and what is taken off, the payslip in English and Urdu,
// Payroll Approval with labor and staff together, and Payroll History for staff. On a computer and a phone.
const PW = 'Ps#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page, phone: Page;
let tenantId = '';

const addDay = (d: string, by: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + by); return x.toISOString().slice(0, 10); };
/** April 2026 without its Sundays. */
const APRIL = Array.from({ length: 30 }, (_, i) => addDay('2026-04-01', i)).filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0);

beforeAll(async () => {
  const { company } = await makeCompany('T_E2SP', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const office = await admin.site.findFirstOrThrow({ where: { tenantId, kind: 'head_office' } });
  const accountant = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } });
  const status = Object.fromEntries((await admin.attendanceStatus.findMany({ where: { tenantId } })).map((s) => [s.meaning === 'present' && s.code === 'P' ? 'P' : s.meaning, s.id]));
  const people = [['S-0001', 'Nadia Rashid', 'Rashid Ahmed', 60000], ['S-0002', 'Omer Saleem', 'Saleem Akhtar', 90000]] as const;
  for (const [number, name, fatherName, salary] of people) {
    const id = (await admin.employee.create({ data: {
      tenantId, number, category: 'staff', name, fatherName, designationId: accountant.id, joiningDate: new Date('2026-01-01'),
      assignments: { create: [{ siteId: office.id, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: salary, setBy: 'Test' }] },
    } })).id;
    for (const date of APRIL) {
      const at = new Date(`${date}T13:00:00Z`), day0 = new Date(`${date}T00:00:00Z`);
      const where = { tenantId_siteId_date_category: { tenantId, siteId: office.id, date: day0, category: 'staff' } };
      const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId: office.id, date: day0, category: 'staff', status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
      // Nadia is absent on 2 and 3 April.
      const statusId = number === 'S-0001' && (date === '2026-04-02' || date === '2026-04-03') ? status.absent! : status.P!;
      await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId: id, statusId, hours: statusId === status.P ? 8 : 0 } });
    }
  }
  const u = await makeUser('t_e2sp_hr', PW, 'user', tenantId);
  await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: office.id, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  app = await startApp();
  hr = await app.signIn('t_e2sp_hr', PW);
  phone = await app.signIn('t_e2sp_hr', PW, { width: 390, height: 800 });
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2SP'); await admin.$disconnect(); });

describe('staff payroll', () => {
  it('Staff Payroll makes a payroll for a salary month: the salary, less the days absent', async () => {
    await hr.goto(`${app.url}/payroll/staff`);
    await hr.getByRole('heading', { name: 'Staff Payroll' }).waitFor();
    await hr.getByRole('button', { name: 'New payroll' }).click();
    const form = hr.getByRole('dialog');
    await form.getByRole('heading', { name: 'New staff payroll' }).waitFor();
    await form.getByLabel('A day in the salary month').fill('2026-04-20');
    await form.getByText('Salary month: 01/04/2026 to 30/04/2026.').waitFor();
    await form.getByRole('button', { name: 'Calculate' }).click();
    await hr.getByRole('heading', { name: /^Payroll SP-/ }).waitFor();
    await hr.getByRole('columnheader', { name: 'Salary' }).waitFor();
    // 60,000 − 2 × 2,000 = 56,000, and 90,000 in full.
    await hr.getByText('146,000.00').first().waitFor();
    await hr.getByRole('button', { name: 'Nadia Rashid' }).click();
    const item = hr.getByRole('dialog');
    await item.getByRole('cell', { name: 'Absent days' }).waitFor();
    await item.getByRole('cell', { name: '−4,000.00' }).waitFor();
    await item.getByRole('columnheader', { name: 'Day rate' }).waitFor();
    await app.shot(hr, 'sp1-staff-payroll');
    await item.getByRole('link', { name: 'Payslip' }).click();
    await hr.getByRole('heading', { name: /^Payslips SP-/ }).waitFor();
    const slip = hr.getByRole('article', { name: /Nadia Rashid/ });
    await slip.getByText('تنخواہ کی پرچی').waitFor();
    await slip.getByText('Salary month').waitFor();
    await slip.getByText('غیر حاضری کے دن').waitFor();
    await slip.getByText('56,000.00').waitFor();
    await app.shot(hr, 'sp2-payslip');
  });

  it('Payroll Approval lists staff payroll with labor payroll, and opens it on the Staff Payroll page', async () => {
    await hr.goBack();
    await hr.goto(`${app.url}/payroll/staff`);
    await hr.getByRole('link', { name: /^SP-/ }).click();
    await hr.getByRole('button', { name: 'Send for approval' }).click();
    await hr.getByText('Sent for approval.').waitFor();
    await hr.goto(`${app.url}/payroll/approval`);
    await hr.getByText(/Staff Payroll, /).waitFor();
    await hr.getByRole('link', { name: /^SP-/ }).click();
    await hr.waitForURL(/\/payroll\/staff\/[0-9a-f-]{36}$/);
    await hr.getByRole('link', { name: 'Staff Payroll' }).first().waitFor();
    await hr.getByRole('button', { name: 'Approve' }).click();
    await hr.getByText('Payroll approved.').waitFor();
    await hr.getByRole('button', { name: 'Finalize' }).click();
    await hr.getByRole('alertdialog').or(hr.getByRole('dialog')).getByRole('button', { name: 'Finalize', exact: true }).click();
    await hr.getByText('Payroll finalized.').waitFor();
  });

  it('Payroll History shows staff payroll under Staff, and the salary register prints it', async () => {
    await hr.goto(`${app.url}/payroll/history`);
    await hr.getByRole('radio', { name: 'Staff' }).or(hr.getByRole('button', { name: 'Staff', exact: true })).click();
    await hr.getByLabel('From', { exact: true }).fill('2026-04-01');
    await hr.getByRole('link', { name: /^SP-/ }).click();
    await hr.getByRole('link', { name: 'Salary register' }).click();
    await hr.getByRole('heading', { name: /^Salary register SP-/ }).waitFor();
    await hr.getByText('Total, 2 staff').waitFor();
    await app.shot(hr, 'sp3-salary-register');
  });

  it('By site, All: labor and staff for the accountant, and an Excel file with the total of each project', async () => {
    await hr.goto(`${app.url}/payroll/history?tab=sites&category=all`);
    await hr.getByLabel('From', { exact: true }).fill('2026-04-01');
    await hr.getByText(/· Staff$/).first().waitFor();
    await hr.getByRole('row', { name: /^Total/ }).last().getByText('146,000.00').waitFor();
    const [file] = await Promise.all([hr.waitForEvent('download'), hr.getByRole('button', { name: 'Excel', exact: true }).click()]);
    expect(file.suggestedFilename()).toMatch(/^Payroll by site 2026-04-01 to .*\.xlsx$/);
    const text = fs.readFileSync(await file.path(), 'utf8');
    for (const t of ['Payroll', 'Staff', 'Rounding', 'Total, no project', 'Labor and staff']) expect(text).toContain(t);
    await app.shot(hr, 'sp5-payroll-by-site-all');
  });

  it('on a phone the staff payroll reads as cards', async () => {
    await phone.goto(`${app.url}/payroll/staff`);
    await phone.getByRole('link', { name: /^SP-/ }).click();
    await phone.getByRole('button', { name: 'Omer Saleem' }).waitFor();
    await app.shot(phone, 'sp4-staff-payroll-phone');
  });
});
