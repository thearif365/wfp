import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, rolePermissions, type AttendanceLines, type PayrollRunDetail, type PayReportLines } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// Reports made of lines (Phase 9): absent employees and the overtime register from attendance; overtime payments, deductions and
// advance recoveries from finalized payroll. Filters by dates, project, site, category and person; only sites the reader may see.
const app = createApp();
const PW = 'Pa#12345';
let tenantId = '', A = '', B = '', w1 = '', w2 = '', hrId = '';
const S: Record<string, string> = {};
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
});
let hr: ReturnType<typeof call>, boss: ReturnType<typeof call>, blind: ReturnType<typeof call>;
const data = <T>(r: request.Response) => { if (r.status >= 300) throw new Error(`${r.status}: ${r.body.error?.message}`); return r.body.data as T; };
const R = '?from=2026-03-01&to=2026-03-31';

async function worker(siteId: string, pay: number, n: number) {
  const designationId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } })).id;
  return (await admin.employee.create({ data: {
    tenantId, number: `L-${n}`, category: 'labor', name: `Worker ${n}`, designationId, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: pay, setBy: 'Test' }] },
  } })).id;
}
/** Marks the days, Sundays left out; `odd` gives one day another mark and overtime. */
async function mark(employeeId: string, siteId: string, from: string, to: string, odd: Record<string, [string, number, string]> = {}) {
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() === 0) continue;
    const date = d.toISOString().slice(0, 10), day0 = new Date(d), at = new Date(`${date}T13:00:00Z`);
    const [code, ot, otStatus] = odd[date] ?? ['P', 0, 'none'];
    const where = { tenantId_siteId_date_category: { tenantId, siteId, date: day0, category: 'labor' as const } };
    const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId, date: day0, category: 'labor', status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
    await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId, statusId: S[code]!, hours: code === 'P' ? 8 : 0, overtime: ot, overtimeStatus: otStatus } });
  }
}

beforeAll(async () => {
  const co = await makeCompany('T_RLN', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  S.A = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, meaning: 'absent' } })).id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  hrId = (await makeUser('t_rln_hr', PW, 'company_owner', tenantId)).id;
  const m = await makeUser('t_rln_boss', PW, 'user', tenantId);
  const x = await makeUser('t_rln_blind', PW, 'user', tenantId);
  await admin.userSite.create({ data: { tenantId, userId: m.id, siteId: A, permissions: rolePermissions('management', MODULE_KEYS) } });
  await admin.userSite.create({ data: { tenantId, userId: x.id, siteId: A, permissions: rolePermissions('management', MODULE_KEYS).filter((k) => !k.startsWith('payroll.')) } });
  hr = call(await signIn(app, 't_rln_hr', PW));
  boss = call(await signIn(app, 't_rln_boss', PW));
  blind = call(await signIn(app, 't_rln_blind', PW));
  w1 = await worker(A, 1500, 1);
  w2 = await worker(B, 1300, 2);
  // w1: 2 March overtime 2 hours approved, 3 March absent, 4 March overtime 1 hour still waiting. w2: absent on 5 March.
  await mark(w1, A, '2026-03-01', '2026-03-15', { '2026-03-02': ['P', 2, 'approved'], '2026-03-03': ['A', 0, 'none'], '2026-03-04': ['P', 1, 'pending'] });
  await mark(w2, B, '2026-03-01', '2026-03-15', { '2026-03-05': ['A', 0, 'none'] });
  // An advance of 5,000 taken back at the next payroll, and a one-off deduction of 700 for w1.
  await admin.advance.create({ data: { tenantId, number: 'ADV-1', employeeId: w1, siteId: A, givenOn: new Date('2026-02-25'), amount: 5000, how: 'all', startsOn: new Date('2026-03-01'), reason: 'Family need', givenBy: 'HR', givenById: hrId } });
  await admin.payrollAdjustment.create({ data: { tenantId, employeeId: w1, kind: 'deduction', amount: 700, forDate: new Date('2026-03-10'), reason: 'Lost helmet', madeBy: 'HR', madeById: hrId } });
  for (const siteId of [A, B]) {
    const run = data<PayrollRunDetail>(await hr.post('/payroll/runs', { category: 'labor', date: '2026-03-05', scope: 'site', siteId }));
    for (const step of ['submit', 'approve', 'finalize']) data(await hr.post(`/payroll/runs/${run.id}/${step}`));
  }
}, 120_000);
afterAll(async () => { await dropCompany('T_RLN'); await admin.$disconnect(); });

describe('reports made of lines', () => {
  it('absent employees: each absent mark, at the site of that day, filtered by site and person', async () => {
    const d = data<AttendanceLines>(await hr.get(`/reports/attendance-lines/absent${R}`));
    expect(d.rows.map((r) => [r.date, r.site.code, r.employee.number])).toEqual([['2026-03-03', 'S01', 'L-1'], ['2026-03-05', 'S02', 'L-2']]);
    expect(data<AttendanceLines>(await hr.get(`/reports/attendance-lines/absent${R}&siteId=${B}`)).rows).toHaveLength(1);
    expect(data<AttendanceLines>(await hr.get(`/reports/attendance-lines/absent${R}&employeeId=${w1}`)).rows.map((r) => r.date)).toEqual(['2026-03-03']);
    expect(data<AttendanceLines>(await hr.get(`/reports/attendance-lines/absent${R}&category=staff`)).rows).toHaveLength(0);
  });

  it('the overtime register: every entry with overtime and whether it was approved', async () => {
    const d = data<AttendanceLines>(await hr.get(`/reports/attendance-lines/overtime${R}`));
    expect(d.rows.map((r) => [r.date, r.overtime, r.overtimeStatus])).toEqual([['2026-03-02', 2, 'approved'], ['2026-03-04', 1, 'pending']]);
  });

  it('from finalized payroll: overtime paid, deductions and advances taken back', async () => {
    const ot = data<PayReportLines>(await hr.get(`/reports/payroll-lines/overtime${R}`));
    // Only the approved 2 hours are paid: 2 × 1,500 ÷ 8 × 1.5.
    expect(ot.rows.map((r) => [r.employee.number, r.quantity, r.amount])).toEqual([['L-1', 2, 562.5]]);
    expect(ot.rows[0]!.run.number).toBeTruthy();
    const less = data<PayReportLines>(await hr.get(`/reports/payroll-lines/deductions${R}`));
    expect(less.rows.map((r) => [r.employee.number, r.amount])).toEqual([['L-1', 700]]);
    const adv = data<PayReportLines>(await hr.get(`/reports/payroll-lines/advances${R}`));
    expect(adv.rows.map((r) => [r.employee.number, r.label, r.amount])).toEqual([['L-1', 'Advance ADV-1', 5000]]);
    expect(data<PayReportLines>(await hr.get('/reports/payroll-lines/advances?from=2026-04-01&to=2026-04-30')).rows).toHaveLength(0);
  });

  it('a reader of one site sees that site only; payroll lines need Payroll "View"; bad dates and kinds are refused', async () => {
    expect(data<AttendanceLines>(await boss.get(`/reports/attendance-lines/absent${R}`)).rows.map((r) => r.site.id)).toEqual([A]);
    expect((await boss.get(`/reports/attendance-lines/absent${R}&siteId=${B}`)).status).toBe(404);
    expect(data<AttendanceLines>(await blind.get(`/reports/attendance-lines/absent${R}`)).rows).toHaveLength(1);
    expect((await blind.get(`/reports/payroll-lines/advances${R}`)).status).toBe(403);
    expect((await hr.get('/reports/attendance-lines/absent?from=2025-01-01&to=2026-03-31')).status).toBe(400);
    expect((await hr.get(`/reports/attendance-lines/present${R}`)).status).toBe(400);
  });
});
