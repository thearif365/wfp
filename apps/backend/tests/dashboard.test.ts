import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, rolePermissions, type HrDashboard, type PayrollRunDetail } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// The HR dashboard (Phase 9): people and marks of one day at the sites the reader may see, sheets still due, what waits for a
// decision, the day's estimated cost, and payroll from payroll runs only.
const app = createApp();
const PW = 'Pa#12345';
const DAY = '2026-03-02'; // a Monday
let tenantId = '', A = '', B = '', hrId = '', w1 = '', w2 = '', w3 = '', clerk = '';
const S: Record<string, string> = {};
let hr: ReturnType<typeof call>, boss: ReturnType<typeof call>;
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
});
const data = <T>(r: request.Response) => { if (r.status >= 300) throw new Error(`${r.status}: ${r.body.error?.message}`); return r.body.data as T; };
let n = 0;

async function person(category: 'labor' | 'staff', siteId: string, pay: number, joined = '2026-01-01') {
  n += 1;
  const designationId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } })).id;
  return (await admin.employee.create({ data: {
    tenantId, number: `E-${n}`, category, name: `Person ${n}`, designationId, joiningDate: new Date(joined),
    assignments: { create: [{ siteId, fromDate: new Date(joined) }] }, pay: { create: [{ fromDate: new Date(joined), amount: pay, setBy: 'Test' }] },
  } })).id;
}
async function mark(employeeId: string, siteId: string, category: 'labor' | 'staff', date: string, code: string, overtime = 0, overtimeStatus = 'none') {
  const day0 = new Date(`${date}T00:00:00Z`), at = new Date(`${date}T13:00:00Z`);
  const where = { tenantId_siteId_date_category: { tenantId, siteId, date: day0, category } };
  const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId, date: day0, category, status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
  await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId, statusId: S[code]!, hours: code === 'P' ? 8 : 0, overtime, overtimeStatus } });
}

beforeAll(async () => {
  const co = await makeCompany('T_DASH', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  S.A = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, meaning: 'absent' } })).id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  await admin.sitePerson.create({ data: { tenantId, siteId: A, role: 'timekeeper', name: 'Karim Keeper', fromDate: new Date('2026-01-01') } });
  const u = await makeUser('t_dash_hr', PW, 'company_owner', tenantId);
  hrId = u.id;
  const m = await makeUser('t_dash_boss', PW, 'user', tenantId);
  for (const siteId of [A, B]) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  await admin.userSite.create({ data: { tenantId, userId: m.id, siteId: A, permissions: rolePermissions('management', MODULE_KEYS) } });
  hr = call(await signIn(app, 't_dash_hr', PW));
  boss = call(await signIn(app, 't_dash_boss', PW));

  // Site A on 2 March: one worker present with overtime waiting, one absent; a staff member present. Site B: nothing entered.
  w1 = await person('labor', A, 1500);
  w2 = await person('labor', A, 1200, '2026-03-01');
  clerk = await person('staff', A, 60000, '2026-03-01');
  w3 = await person('labor', B, 1300, '2026-03-01');
  await mark(w1, A, 'labor', DAY, 'P', 2, 'pending');
  await mark(w2, A, 'labor', DAY, 'A');
  await mark(clerk, A, 'staff', DAY, 'P');
  await admin.attendanceCorrection.create({ data: { tenantId, siteId: A, employeeId: w2, date: new Date(DAY), category: 'labor', oldStatusId: S.A, newStatusId: S.P!, newHours: 8, reason: 'Came late', status: 'pending', requestedBy: 'Keeper', requestedById: hrId } });
  await admin.medicalLeave.create({ data: { tenantId, employeeId: w3, siteId: B, category: 'labor', fromDate: new Date('2026-03-03'), toDate: new Date('2026-03-03'), days: 1, note: 'Fever', status: 'pending', reportedBy: 'Keeper', reportedById: hrId } });
  // The labor pay period before (16 to 28 February) for w1, sent for approval.
  for (let d = new Date('2026-02-16T00:00:00Z'); d <= new Date('2026-02-28T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() !== 0) await mark(w1, A, 'labor', d.toISOString().slice(0, 10), 'P');
  }
});
afterAll(async () => { await dropCompany('T_DASH'); await admin.$disconnect(); });

describe('the HR dashboard', () => {
  let run: PayrollRunDetail;
  it('counts people, marks, sheets due and what waits, per site and in all', async () => {
    run = data(await hr.post('/payroll/runs', { category: 'labor', date: '2026-02-20', scope: 'site', siteId: A }));
    data(await hr.post(`/payroll/runs/${run.id}/submit`));
    const d = data<HrDashboard>(await hr.get(`/reports/dashboard?date=${DAY}`));
    expect(d.counts).toMatchObject({ projects: 1, labor: 3, staff: 1, present: 2, absent: 1, corrections: 1, overtime: 1, medical: 1, payrollWaiting: 1 });
    const a = d.sites.find((s) => s.id === A)!, b = d.sites.find((s) => s.id === B)!;
    expect(a).toMatchObject({ timekeepers: ['Karim Keeper'], manpower: { labor: 2, staff: 1 }, present: { labor: 1, staff: 1 }, absent: 1,
      sheets: { labor: { state: 'done' }, staff: { state: 'done' } }, issues: { corrections: 1, overtime: 1, medical: 0 } });
    // Nothing entered at B, and the day is long past: overdue.
    expect(b).toMatchObject({ manpower: { labor: 1, staff: 0 }, sheets: { labor: { state: 'new', overdue: true }, staff: { state: 'none' } }, issues: { medical: 1 } });
    expect(d.counts.sheetsOverdue).toBeGreaterThanOrEqual(1);
  });

  it('the day costs an estimate: 1,500 for the worker (overtime still waits), 2,000 for the staff member', async () => {
    const d = data<HrDashboard>(await hr.get(`/reports/dashboard?date=${DAY}`));
    expect(d.cost).toMatchObject({ labor: 1500, staff: 2000, overtime: 0, total: 3500 });
    expect(d.sites.find((s) => s.id === A)!.cost).toBe(3500);
  });

  it('payroll comes from payroll runs: the last labor pay period, not yet finalized, nothing payable', async () => {
    const d = data<HrDashboard>(await hr.get(`/reports/dashboard?date=${DAY}`));
    expect(d.payroll!.labor).toMatchObject({ from: '2026-02-16', to: '2026-02-28', runs: 1, done: 0, people: 1, net: run.net });
    expect(d.payroll).toMatchObject({ payable: 0, paidThisMonth: 0 });
    data(await hr.post(`/payroll/runs/${run.id}/approve`));
    data(await hr.post(`/payroll/runs/${run.id}/finalize`));
    const after = data<HrDashboard>(await hr.get(`/reports/dashboard?date=${DAY}`));
    expect(after.payroll).toMatchObject({ labor: { done: 1 }, payable: run.net });
    expect(after.counts.payrollWaiting).toBe(0);
  });

  it('a reader of one site sees only that site; a day in the future is refused', async () => {
    const d = data<HrDashboard>(await boss.get(`/reports/dashboard?date=${DAY}`));
    expect(d.sites.map((s) => s.id)).toEqual([A]);
    expect(d.counts).toMatchObject({ labor: 2, medical: 0 });
    expect((await hr.get('/reports/dashboard?date=2099-01-01')).status).toBe(400);
  });
});
