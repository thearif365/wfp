import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { afterAll, beforeAll, describe, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// The steps of a labor payroll in the browser: the HR officer makes it and sends it for approval; the HR manager finds it on
// Payroll Approval, sends it back with a note, then approves and finalizes it; wages are marked paid one worker and then all;
// on a phone the payroll reads as cards; last it is reversed with a reason.
const PW = 'Ps#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let officer: Page, manager: Page, phone: Page;
let tenantId = '', site = '', present = '';

const addDay = (d: string, by: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + by); return x.toISOString().slice(0, 10); };
const WORKDAYS = Array.from({ length: 15 }, (_, i) => addDay('2026-03-01', i)).filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0);

beforeAll(async () => {
  const { company } = await makeCompany('T_E2PS', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'RAVI', name: 'Ravi Bridge', statusId: status.id } });
  site = (await admin.site.create({ data: { tenantId, code: 'S01', name: 'Ravi Bridge Site', projectId: p.id } })).id;
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  present = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'P' } })).id;
  for (const [number, name, wage] of [['L-0001', 'Imran Khalid', 1500], ['L-0002', 'Bilal Aslam', 1400]] as const) {
    const id = (await admin.employee.create({ data: {
      tenantId, number, category: 'labor', name, designationId: mason.id, joiningDate: new Date('2026-01-01'),
      assignments: { create: [{ siteId: site, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: wage, setBy: 'Test' }] },
    } })).id;
    for (const date of WORKDAYS) {
      const at = new Date(`${date}T18:00:00Z`), day0 = new Date(`${date}T00:00:00Z`);
      const where = { tenantId_siteId_date_category: { tenantId, siteId: site, date: day0, category: 'labor' } };
      const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId: site, date: day0, category: 'labor', status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
      await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId: id, statusId: present, hours: 8 } });
    }
  }
  for (const [id, role] of [['officer', 'hr-officer'], ['manager', 'hr-manager']] as const) {
    const u = await makeUser(`t_e2ps_${id}`, PW, 'user', tenantId);
    await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: site, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  app = await startApp();
  officer = await app.signIn('t_e2ps_officer', PW);
  manager = await app.signIn('t_e2ps_manager', PW);
  phone = await app.signIn('t_e2ps_manager', PW, { width: 390, height: 800 });
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2PS'); await admin.$disconnect(); });

const confirmBox = (p: Page) => p.getByRole('alertdialog').or(p.getByRole('dialog'));
let runUrl = '';

describe('the steps of a payroll', () => {
  it('the HR officer makes it and sends it for approval', async () => {
    await officer.goto(`${app.url}/payroll/labor`);
    await officer.getByRole('button', { name: 'New payroll' }).click();
    await officer.getByRole('dialog').getByLabel('A day in the pay period').fill('2026-03-10');
    await officer.getByRole('dialog').getByRole('button', { name: 'Calculate' }).click();
    await officer.getByRole('heading', { name: /^Payroll LP-S01-/ }).waitFor();
    runUrl = officer.url();
    await officer.getByRole('button', { name: 'Send for approval' }).click();
    await officer.getByText('Sent for approval.').waitFor();
    await officer.getByText('Waiting for approval').first().waitFor();
    await app.shot(officer, 'ps1-sent');
  });

  it('the HR manager finds it on Payroll Approval and sends it back with a note', async () => {
    await manager.goto(`${app.url}/payroll/approval`);
    const row = manager.getByRole('row', { name: /LP-S01-/ });
    await row.getByText('34,800.00').first().waitFor();
    await app.shot(manager, 'ps2-approval-list');
    await row.getByRole('link').click();
    await manager.getByRole('button', { name: 'Send back' }).click();
    await manager.getByRole('dialog').getByLabel('What should be looked at again?').fill('Check the overtime of 10 March');
    await app.shot(manager, 'ps3-send-back');
    await manager.getByRole('dialog').getByRole('button', { name: 'Send back' }).click();
    await manager.getByText('Sent back to HR.').waitFor();
    await manager.getByText('Check the overtime of 10 March').waitFor();
  });

  it('sent again, it is approved and finalized', async () => {
    await officer.goto(runUrl);
    await officer.getByRole('button', { name: 'Send for approval' }).click();
    await officer.getByText('Sent for approval.').waitFor();
    await manager.goto(runUrl);
    await manager.getByRole('button', { name: 'Approve' }).click();
    await manager.getByText('Payroll approved.').waitFor();
    await manager.getByRole('button', { name: 'Finalize' }).click();
    await confirmBox(manager).getByRole('button', { name: 'Finalize', exact: true }).click();
    await manager.getByText('Payroll finalized.').waitFor();
    await manager.getByRole('heading', { name: 'Steps' }).waitFor();
  });

  it('wages are marked paid, one worker and then all', async () => {
    await manager.getByLabel('Paid on').fill('2026-03-16');
    await manager.getByRole('checkbox', { name: 'Pick Imran Khalid' }).check();
    await manager.getByRole('button', { name: /^Mark paid/ }).click();
    await manager.getByText('Marked paid.').waitFor();
    await manager.getByText('1 of 2 paid').waitFor();
    await app.shot(manager, 'ps4-one-paid');
    await manager.getByRole('button', { name: 'All paid' }).click();
    await confirmBox(manager).getByRole('button', { name: 'All paid', exact: true }).click();
    await manager.getByText('All marked paid.').waitFor();
    await manager.getByText('Paid', { exact: true }).first().waitFor();
    await phone.goto(runUrl);
    await phone.getByText('2 of 2 paid').waitFor();
    await app.shot(phone, 'ps5-phone');
  });

  it('it is reversed with a reason', async () => {
    await manager.getByRole('button', { name: 'Reverse' }).click();
    await manager.getByRole('dialog').getByLabel('Why is it reversed?').fill('Wrong site on two workers');
    await manager.getByRole('dialog').getByRole('button', { name: 'Reverse' }).click();
    await manager.getByText('Payroll reversed.').waitFor();
    await manager.getByText(/Reversed: Wrong site on two workers/).waitFor();
    await app.shot(manager, 'ps6-reversed');
  });
});
