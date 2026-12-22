import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, MODULE_KEYS, rolePermissions, type PayrollItemDetail, type PayrollRunDetail, type PayrollSummary } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// Staff payroll through the API: a salary month from staff.schedule, the salary less what is not paid, the requirements' example
// (60,000, 6 days of leave of which 4 are paid: net 56,000), numbering, and labor and staff payrolls kept apart.
const app = createApp();
const PW = 'Pa#12345';
let tenantId = '', HO = '', P = '', PL = '', A = '', accountant = '';
let hr: ReturnType<typeof call>;
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
});
const data = <T>(r: request.Response) => { if (r.status >= 300) throw new Error(`${r.status}: ${r.body.error?.message}`); return r.body.data as T; };
let n = 0;

async function person(category: 'labor' | 'staff', pay: number) {
  n += 1;
  const designationId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } })).id;
  return (await admin.employee.create({ data: {
    tenantId, number: `${category === 'staff' ? 'S' : 'L'}-${String(n).padStart(3, '0')}`, category, name: `Person ${n}`, designationId, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId: HO, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: pay, setBy: 'Test' }] },
  } })).id;
}
/** Every day of April 2026 but Sundays, marked present unless `marks` says otherwise. */
async function april(employeeId: string, category: 'labor' | 'staff', marks: Record<string, string> = {}) {
  for (let d = '2026-04-01'; d <= '2026-04-30'; d = addDays(d, 1)) {
    if (new Date(`${d}T00:00:00Z`).getUTCDay() === 0) continue;
    const date = new Date(`${d}T00:00:00Z`), at = new Date(`${d}T13:00:00Z`);
    const where = { tenantId_siteId_date_category: { tenantId, siteId: HO, date, category } };
    const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId: HO, date, category, status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
    const statusId = marks[d] ?? P;
    await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date, employeeId, statusId, hours: statusId === P ? 8 : 0 } });
  }
}
const make = (category: 'labor' | 'staff', date: string) => hr.post('/payroll/runs', { category, date, scope: 'site', siteId: HO });
const item = async (r: PayrollRunDetail, employeeId: string) => data<PayrollItemDetail>(await hr.get(`/payroll/runs/${r.id}/items/${r.items.find((i) => i.employee.id === employeeId)!.id}`));

beforeAll(async () => {
  const co = await makeCompany('T_STPAY', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  P = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'P' } })).id;
  PL = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, meaning: 'paid_leave' } })).id;
  A = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, meaning: 'absent' } })).id;
  HO = (await admin.site.findFirst({ where: { tenantId, kind: 'head_office' } }) ?? await admin.site.create({ data: { tenantId, code: 'HO', name: 'Head Office', kind: 'head_office' } })).id;
  const u = await makeUser('t_stpay_hr', PW, 'company_owner', tenantId);
  await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: HO, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  hr = call(await signIn(app, 't_stpay_hr', PW));
  accountant = await person('staff', 60000);
  // Six days of paid leave, 6 to 11 April: the allowance of April is 4.
  await april(accountant, 'staff', Object.fromEntries(['2026-04-06', '2026-04-07', '2026-04-08', '2026-04-09', '2026-04-10', '2026-04-11'].map((d) => [d, PL])));
});
afterAll(async () => { await dropCompany('T_STPAY'); await admin.$disconnect(); });

describe('a staff payroll', () => {
  let run: PayrollRunDetail, labor: PayrollRunDetail;
  it('is for the salary month of staff.schedule, numbered SP', async () => {
    expect(data(await hr.get('/payroll/period?category=staff&date=2026-04-20'))).toMatchObject({ from: '2026-04-01', to: '2026-04-30' });
    run = data(await make('staff', '2026-04-20'));
    expect(run).toMatchObject({ category: 'staff', from: '2026-04-01', to: '2026-04-30', status: 'calculated', people: 1, blocking: 0 });
    expect(run.number).toMatch(/^SP-B1-25-/);
  });

  it('the requirements example: 60,000, six days of leave and four of them paid, 2 × 2,000 taken, net 56,000', async () => {
    const x = await item(run, accountant);
    expect(x.lines.map((l) => [l.code, l.quantity, l.rate, l.amount])).toEqual([['salary', null, null, 60000], ['extraLeave', 2, 2000, 4000]]);
    expect(x).toMatchObject({ basic: 60000, gross: 60000, deductions: 4000, net: 56000 });
    // The last two days of leave of the month are the ones above the allowance.
    expect(x.days.filter((d) => d.part === 0 && d.dayKind === 'work').map((d) => d.date)).toEqual(['2026-04-10', '2026-04-11']);
  });

  it('a labor payroll leaves staff out, and a staff payroll leaves workers out', async () => {
    const worker = await person('labor', 1500);
    await april(worker, 'labor');
    labor = data<PayrollRunDetail>(await make('labor', '2026-04-10'));
    expect(labor.items.map((i) => i.employee.id)).toEqual([worker]);
    const again = data<PayrollRunDetail>(await hr.post(`/payroll/runs/${run.id}/calculate`));
    expect(again.items.map((i) => i.employee.id)).toEqual([accountant]);
  });

  it('a second staff payroll for the same month is refused', async () => {
    expect((await make('staff', '2026-04-05')).status).toBe(409);
  });

  it('an absence is taken at salary ÷ 30, and finalizing gives payslip numbers PS', async () => {
    const day = await admin.attendanceEntry.findFirstOrThrow({ where: { employeeId: accountant, date: new Date('2026-04-02') } });
    await admin.attendanceEntry.update({ where: { id: day.id }, data: { statusId: A, hours: 0 } });
    const r = data<PayrollRunDetail>(await hr.post(`/payroll/runs/${run.id}/calculate`));
    expect(r.items[0]).toMatchObject({ net: 54000 });
    data(await hr.post(`/payroll/runs/${r.id}/submit`));
    data(await hr.post(`/payroll/runs/${r.id}/approve`));
    const done = data<PayrollRunDetail>(await hr.post(`/payroll/runs/${r.id}/finalize`));
    expect(done.items[0]!.slipNumber).toMatch(/^PS-B1-25-/);
  });

  it('the summary for the accountant: staff by site adds up to the payroll, and without a category labor and staff come as a row each', async () => {
    const staff = data<PayrollSummary>(await hr.get('/payroll/summary?category=staff&from=2026-04-01&to=2026-04-30'));
    expect(staff.rows).toHaveLength(1);
    expect(staff.rows[0]).toMatchObject({ category: 'staff', site: { id: HO }, people: 1, basic: 60000, gross: 60000, deductions: 6000, net: 54000 }); // 2 days of extra leave and 1 absent, at 2,000
    expect(staff.runs).toBe(1);
    // The labor payroll is not finalized yet: only staff.
    expect(data<PayrollSummary>(await hr.get('/payroll/summary?from=2026-04-01&to=2026-04-30')).rows.map((r) => r.category)).toEqual(['staff']);
    for (const step of ['submit', 'approve', 'finalize']) data(await hr.post(`/payroll/runs/${labor.id}/${step}`));
    const all = data<PayrollSummary>(await hr.get('/payroll/summary?from=2026-04-01&to=2026-04-30'));
    expect(all.runs).toBe(2);
    expect(all.rows.map((r) => [r.site.id, r.category])).toEqual([[HO, 'labor'], [HO, 'staff']]);
    expect(all.rows[0]!.net).toBe(labor.net);
    expect(all.rows[1]!.net).toBe(54000);
    expect((await hr.get('/payroll/summary?category=everyone&from=2026-04-01&to=2026-04-30')).status).toBe(400);
  });
});
