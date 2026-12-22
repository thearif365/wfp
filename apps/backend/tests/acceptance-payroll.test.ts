import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, rolePermissions, type PayrollItemDetail, type PayrollPrint, type PayrollRunDetail } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// Acceptance tests 6, 7 and 9 (docs/REQUIREMENTS.md section 23), end to end as HR does them: rules changed on the Rules page
// (through changeRules), payroll made, approved and finalized through the API.
//  6. Dynamic overtime: the multiplier goes from 1.5 to 2 part-way through a period; the payroll pays each hour at the rate of its day.
//  7. Dynamic payroll frequency: labor pay changes from twice a month to every week; periods and payrolls follow the new schedule.
//  9. Historical payroll protection: a finalized payroll, then a salary change and a rule change; the payroll stays exactly as it was.
const app = createApp();
const PW = 'Pa#12345';
let tenantId = '', A = '', mason = '', P = '';
let hr: ReturnType<typeof call>;
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
});
const data = <T>(r: request.Response) => { if (r.status >= 300) throw new Error(`${r.status}: ${r.body.error?.message}`); return r.body.data as T; };
let n = 0;

async function worker(wage: number) {
  n += 1;
  return (await admin.employee.create({ data: {
    tenantId, number: `W-${String(n).padStart(3, '0')}`, category: 'labor', name: `Worker ${n}`, designationId: mason, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId: A, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: wage, setBy: 'Test' }] },
  } })).id;
}
async function present(employeeId: string, date: string, overtime = 0) {
  const at = new Date(`${date}T18:00:00Z`), day0 = new Date(`${date}T00:00:00Z`);
  const where = { tenantId_siteId_date_category: { tenantId, siteId: A, date: day0, category: 'labor' } };
  const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: {
    tenantId, siteId: A, date: day0, category: 'labor', status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at,
  } });
  await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId, statusId: P, hours: 8, overtime, overtimeStatus: overtime ? 'approved' : 'none' } });
}
const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() !== 0) out.push(d.toISOString().slice(0, 10));
  return out;
};
const rule = (key: string, value: object, from: string) => hr.post('/rules', { key, scope: 'company', category: 'labor', value, from, reason: 'Company policy' });
const payroll = (date: string) => hr.post('/payroll/runs', { category: 'labor', date, scope: 'site', siteId: A });
const finalize = async (r: PayrollRunDetail) => {
  data(await hr.post(`/payroll/runs/${r.id}/submit`));
  data(await hr.post(`/payroll/runs/${r.id}/approve`));
  return data<PayrollRunDetail>(await hr.post(`/payroll/runs/${r.id}/finalize`));
};
const lines = async (r: PayrollRunDetail, employeeId: string) => data<PayrollItemDetail>(await hr.get(`/payroll/runs/${r.id}/items/${r.items.find((i) => i.employee.id === employeeId)!.id}`)).lines;

beforeAll(async () => {
  const co = await makeCompany('T_ACPAY', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  P = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'P' } })).id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'RAVI', name: 'Ravi Bridge', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  const u = await makeUser('t_acpay_hr', PW, 'company_owner', tenantId);
  await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: A, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  hr = call(await signIn(app, 't_acpay_hr', PW));
});
afterAll(async () => { await dropCompany('T_ACPAY'); await admin.$disconnect(); });

let march: PayrollRunDetail, w1 = '';

describe('acceptance test 6: dynamic overtime', () => {
  it('the multiplier goes from 1.5 to 2 on 9 March: hours before are paid at 281.25, hours after at 375', async () => {
    w1 = await worker(1500);
    for (const d of days('2026-03-01', '2026-03-15')) await present(w1, d, d === '2026-03-03' || d === '2026-03-10' ? 2 : 0);
    expect((await rule('overtime.multiplier', { workday: 2, holiday: 2 }, '2026-03-09')).status).toBe(201);
    march = data(await payroll('2026-03-10'));
    const ot = (await lines(march, w1)).filter((l) => l.code === 'overtime').map((l) => [l.quantity, l.rate, l.amount]);
    // 1,500 ÷ 8 hours = 187.50 an hour; × 1.5 = 281.25 before 9 March, × 2 = 375 from 9 March.
    // Net is rounded to whole rupees by the company's rounding rule.
    expect(ot).toEqual([[2, 281.25, 562.5], [2, 375, 750]]);
    expect(march.items[0]).toMatchObject({ basic: 18000, overtime: 1312.5, gross: 19312.5, rounding: 0.5, net: 19313 });
  });
});

describe('acceptance test 9: historical payroll protection', () => {
  it('finalized, then a salary change and a rule change: the payroll and its prints stay exactly as they were', async () => {
    march = await finalize(march);
    const before = { run: march, print: data<PayrollPrint>(await hr.get(`/payroll/runs/${march.id}/print`)), lines: await lines(march, w1) };

    // Salary: not from a day the payroll paid; from the day after, yes.
    expect((await hr.post(`/employees/${w1}/pay`, { fromDate: '2026-03-01', amount: 1800, reason: 'Raise' })).status).toBe(409);
    expect((await hr.post(`/employees/${w1}/pay`, { fromDate: '2026-03-16', amount: 1800, reason: 'Raise' })).status).toBe(201);
    // Company rules: overtime multiplier and working hours, not from a paid day; from the next period, yes.
    expect((await rule('overtime.multiplier', { workday: 2.5, holiday: 2.5 }, '2026-03-12')).status).toBe(409);
    expect((await rule('overtime.multiplier', { workday: 2.5, holiday: 2.5 }, '2026-03-16')).status).toBe(201);
    expect((await rule('hours.standard', { hours: 9 }, '2026-03-16')).status).toBe(201);

    const after = data<PayrollRunDetail>(await hr.get(`/payroll/runs/${march.id}`));
    expect(after).toMatchObject({ status: 'finalized', outOfDate: false, mayCalculate: false, mayDelete: false });
    expect(after.items).toEqual(before.run.items);
    expect([after.gross, after.net]).toEqual([before.run.gross, before.run.net]);
    expect(await lines(after, w1)).toEqual(before.lines);
    expect(data<PayrollPrint>(await hr.get(`/payroll/runs/${march.id}/print`)).items).toEqual(before.print.items);
    expect((await hr.post(`/payroll/runs/${march.id}/calculate`)).status).toBe(400);

    // The next payroll uses the new wage and the new rules.
    for (const d of days('2026-03-16', '2026-03-31')) await present(w1, d, d === '2026-03-17' ? 2 : 0);
    const next = data<PayrollRunDetail>(await payroll('2026-03-20'));
    const ot = (await lines(next, w1)).find((l) => l.code === 'overtime')!;
    // 1,800 ÷ 9 hours = 200 an hour × 2.5 = 500.
    expect([ot.quantity, ot.rate, ot.amount]).toEqual([2, 500, 1000]);
    expect((await lines(next, w1)).find((l) => l.code === 'days')).toMatchObject({ quantity: 14, rate: 1800, amount: 25200 });
  });
});

describe('acceptance test 7: dynamic payroll frequency', () => {
  it('twice a month until May, then every week from Monday 1 June: the periods and payrolls follow', async () => {
    const period = async (date: string) => data<{ from: string; to: string; previous: { from: string; to: string } }>(await hr.get(`/payroll/period?category=labor&date=${date}`));
    expect(await period('2026-05-20')).toMatchObject({ from: '2026-05-16', to: '2026-05-31' });
    expect((await rule('labor.schedule', { how: 'weekly', weekday: '1' }, '2026-06-03')).status).toBe(400); // in the middle of a period
    expect((await rule('labor.schedule', { how: 'weekly', weekday: '1' }, '2026-06-01')).status).toBe(201);
    expect(await period('2026-05-20')).toMatchObject({ from: '2026-05-16', to: '2026-05-31' });
    expect(await period('2026-06-03')).toMatchObject({ from: '2026-06-01', to: '2026-06-07', previous: { from: '2026-05-16', to: '2026-05-31' } });
    expect(await period('2026-06-10')).toMatchObject({ from: '2026-06-08', to: '2026-06-14', previous: { from: '2026-06-01', to: '2026-06-07' } });

    const w = await worker(1200);
    for (const d of days('2026-05-16', '2026-06-14')) await present(w, d);
    const may = data<PayrollRunDetail>(await payroll('2026-05-25'));
    const week = data<PayrollRunDetail>(await payroll('2026-06-10'));
    expect([may.from, may.to, week.from, week.to]).toEqual(['2026-05-16', '2026-05-31', '2026-06-08', '2026-06-14']);
    // 16 to 31 May has 13 working days (17, 24 and 31 May are Sundays); 8 to 13 June has 6 (14 June is a Sunday).
    const paid = (r: PayrollRunDetail) => r.items.find((i) => i.employee.id === w)!.daysPaid;
    expect([paid(may), paid(week)]).toEqual([13, 6]);

    // And every two weeks from 15 June, the start of a week.
    expect((await rule('labor.schedule', { how: 'twoweeks', anchor: '2026-06-15' }, '2026-06-15')).status).toBe(201);
    expect(await period('2026-06-27')).toMatchObject({ from: '2026-06-15', to: '2026-06-28' });
  });
});
