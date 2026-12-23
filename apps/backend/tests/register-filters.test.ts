import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, type LeaveRegisterPage, type MedicalRegisterPage, type MonthPerson, type PayrollRunPage, type SheetRow } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// Phase 10, gap 1: the older registers (leave, medical leave, attendance history, payroll history) filter by project and by one person,
// like the reports of Phase 9.
const app = createApp();
const PW = 'Pa#12345';
let tenantId = '', P1 = '', P2 = '', A = '', B = '', w1 = '', w2 = '', userId = '';
let hr: (p: string) => Promise<request.Response>;
const data = <T>(r: request.Response) => { if (r.status >= 300) throw new Error(`${r.status}: ${r.body.error?.message}`); return r.body.data as T; };
const R = 'from=2026-03-01&to=2026-03-31';

async function worker(siteId: string, n: number) {
  const designationId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } })).id;
  return (await admin.employee.create({ data: {
    tenantId, number: `L-${n}`, category: 'labor', name: `Worker ${n}`, designationId, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: 1500, setBy: 'Test' }] },
  } })).id;
}
async function leaveDay(employeeId: string, siteId: string, date: string, statusId: string) {
  const day0 = new Date(`${date}T00:00:00Z`), at = new Date(`${date}T13:00:00Z`);
  const day = await admin.attendanceDay.create({ data: { tenantId, siteId, date: day0, category: 'labor', status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
  await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId, statusId, hours: 0, overtime: 0, overtimeStatus: 'none' } });
}
async function medical(employeeId: string, siteId: string) {
  await admin.medicalLeave.create({ data: {
    tenantId, employeeId, siteId, category: 'labor', fromDate: new Date('2026-03-10'), toDate: new Date('2026-03-10'), days: 1, paidDays: 1,
    dates: [{ date: '2026-03-10', code: 'ML', paid: true, usesLeave: false, was: null }], note: 'Fever', status: 'approved', reportedBy: 'Keeper', reportedById: userId,
  } });
}
async function run(number: string, siteId: string) {
  const at = new Date('2026-03-20T10:00:00Z');
  await admin.payrollRun.create({ data: {
    tenantId, number, category: 'labor', periodFrom: new Date('2026-03-01'), periodTo: new Date('2026-03-15'), scope: 'site', siteId, status: 'finalized',
    calculatedAt: at, calculatedBy: 'HR', calculatedById: userId, createdBy: 'HR', createdById: userId,
  } });
}

beforeAll(async () => {
  const co = await makeCompany('T_RGF', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  P1 = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  P2 = (await admin.project.create({ data: { tenantId, code: 'P2', name: 'Bridge', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId: P1, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId: P2, code: 'S02', name: 'River Side' } })).id;
  userId = (await makeUser('t_rgf_hr', PW, 'company_owner', tenantId)).id;
  const auth = await signIn(app, 't_rgf_hr', PW);
  hr = (p) => request(app).get(`/api/v1${p}`).set('Authorization', auth);
  w1 = await worker(A, 1);
  w2 = await worker(B, 2);
  const paid = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, meaning: 'paid_leave' } })).id;
  await leaveDay(w1, A, '2026-03-03', paid);
  await leaveDay(w2, B, '2026-03-04', paid);
  await medical(w1, A);
  await medical(w2, B);
  await run('LP-1', A);
  await run('LP-2', B);
});
afterAll(async () => { await dropCompany('T_RGF'); await admin.$disconnect(); });

describe('register filters', () => {
  it('the leave register keeps to a project, or to one person', async () => {
    const all = data<LeaveRegisterPage>(await hr(`/leave/register?${R}`));
    expect(all.rows.map((r) => r.employee.number).sort()).toEqual(['L-1', 'L-2']);
    expect(data<LeaveRegisterPage>(await hr(`/leave/register?${R}&projectId=${P2}`)).rows.map((r) => r.employee.number)).toEqual(['L-2']);
    expect(data<LeaveRegisterPage>(await hr(`/leave/register?${R}&employeeId=${w1}`)).rows.map((r) => r.employee.number)).toEqual(['L-1']);
    // a site and another project together: nothing
    expect(data<LeaveRegisterPage>(await hr(`/leave/register?${R}&siteId=${A}&projectId=${P2}`)).rows).toEqual([]);
  });

  it('the medical leave register keeps to a project, or to one person', async () => {
    expect(data<MedicalRegisterPage>(await hr(`/medical-leave/register?${R}`)).rows).toHaveLength(2);
    expect(data<MedicalRegisterPage>(await hr(`/medical-leave/register?${R}&projectId=${P1}`)).rows.map((r) => r.employee.number)).toEqual(['L-1']);
    expect(data<MedicalRegisterPage>(await hr(`/medical-leave/register?${R}&employeeId=${w2}`)).rows.map((r) => r.employee.number)).toEqual(['L-2']);
  });

  it('attendance history keeps to a project, by day and by month', async () => {
    const days = data<{ rows: SheetRow[] }>(await hr(`/attendance/days?${R}&projectId=${P1}`));
    expect(days.rows.map((r) => r.site.name)).toEqual(['Canal Road']);
    const month = data<{ rows: MonthPerson[] }>(await hr(`/attendance/month?month=2026-03&category=labor&projectId=${P2}`));
    expect(month.rows.map((p) => p.number)).toEqual(['L-2']);
  });

  it('payroll history keeps to a project', async () => {
    expect(data<PayrollRunPage>(await hr(`/payroll/runs?status=done&${R}`)).rows.map((r) => r.number).sort()).toEqual(['LP-1', 'LP-2']);
    expect(data<PayrollRunPage>(await hr(`/payroll/runs?status=done&${R}&projectId=${P2}`)).rows.map((r) => r.number)).toEqual(['LP-2']);
  });

  it('refuses a project that is not an id', async () => {
    expect((await hr(`/leave/register?${R}&projectId=nope`)).status).toBe(400);
  });
});
