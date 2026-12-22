import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, rolePermissions, type PayrollItemDetail, type PayrollRunDetail } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// Acceptance tests 4, 5 and 8 (docs/REQUIREMENTS.md section 23), end to end as HR does them: rules changed on the Rules page
// (through changeRules), leave and medical leave asked for and approved, staff payroll made and finalized through the API.
//  4. Dynamic leave policy: paid leave goes from 4 to 6 days a month from May; April and May pay follow the rule of their month.
//  5. Dynamic salary divisor: from 30 to the days in the month from February, for one site; the absence is taken at salary ÷ 30, ÷ 28, ÷ 31.
//  8. Medical leave: a timekeeper reports it, HR is told and approves it; paid while medical.pay says so, taken off once it says not.
const app = createApp();
const PW = 'Pa#12345';
let tenantId = '';
const S: Record<string, string> = {}, SITE: Record<string, string> = {};
let hr: ReturnType<typeof call>, keeper: ReturnType<typeof call>, hrUser = '';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
});
const data = <T>(r: request.Response) => { if (r.status >= 300) throw new Error(`${r.status}: ${r.body.error?.message}`); return r.body.data as T; };
let n = 0;

/** A staff member at one site, from 1 January 2026, with a monthly salary. */
async function staff(site: string, salary: number) {
  n += 1;
  const designationId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } })).id;
  return (await admin.employee.create({ data: {
    tenantId, number: `S-${String(n).padStart(3, '0')}`, category: 'staff', name: `Staff ${n}`, designationId, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId: SITE[site]!, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: salary, setBy: 'Test' }] },
  } })).id;
}
/** Every day but Sundays from `from` to `to`, submitted by the timekeeper: present, unless `marks` says otherwise. */
async function month(employeeId: string, site: string, from: string, to: string, marks: Record<string, string> = {}) {
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() === 0) continue;
    const day = d.toISOString().slice(0, 10), date = new Date(`${day}T00:00:00Z`), at = new Date(`${day}T13:00:00Z`);
    const where = { tenantId_siteId_date_category: { tenantId, siteId: SITE[site]!, date, category: 'staff' } };
    const sheet = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId: SITE[site]!, date, category: 'staff', status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
    const statusId = S[marks[day] ?? 'P']!;
    await admin.attendanceEntry.create({ data: { tenantId, dayId: sheet.id, date, employeeId, statusId, hours: statusId === S.P ? 8 : 0 } });
  }
}
/** A staff rule from a day: for the whole company, or for one site. */
const rule = (key: string, value: object, from: string, site?: string) =>
  hr.post('/rules', { key, ...(site ? { scope: 'site', scopeId: SITE[site] } : { scope: 'company' }), category: 'staff', value, from, reason: 'Company policy' });
const payroll = (site: string, date: string) => hr.post('/payroll/runs', { category: 'staff', date, scope: 'site', siteId: SITE[site] });
const finalize = async (r: PayrollRunDetail) => {
  data(await hr.post(`/payroll/runs/${r.id}/submit`));
  data(await hr.post(`/payroll/runs/${r.id}/approve`));
  return data<PayrollRunDetail>(await hr.post(`/payroll/runs/${r.id}/finalize`));
};
const item = async (r: PayrollRunDetail, employeeId: string) => data<PayrollItemDetail>(await hr.get(`/payroll/runs/${r.id}/items/${r.items.find((i) => i.employee.id === employeeId)!.id}`));
const taken = (x: PayrollItemDetail) => x.lines.filter((l) => l.code !== 'salary' && l.code !== 'rounding').map((l) => [l.code, l.quantity, l.rate, l.amount]);
/** Paid leave asked for by HR: approved at once, as HR may approve its own (or approved next, when the company says not). */
async function leave(employeeId: string, from: string, to: string) {
  const asked = data<{ id: string; state: string }>(await hr.post('/leave', { employeeId, statusId: S.PL, from, to, reason: 'Family wedding' }));
  if (asked.state !== 'approved') data(await hr.post('/leave/decide', { ids: [asked.id], approve: true }));
}

beforeAll(async () => {
  const co = await makeCompany('T_ACSTF', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  S.PL = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, meaning: 'paid_leave' } })).id;
  S.A = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, meaning: 'absent' } })).id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  for (const [code, name] of [['S01', 'Canal Road'], ['S02', 'Mall Road'], ['S03', 'River View']]) SITE[code] = (await admin.site.create({ data: { tenantId, projectId, code, name } })).id;
  const u = await makeUser('t_acstf_hr', PW, 'company_owner', tenantId);
  hrUser = u.id;
  const k = await makeUser('t_acstf_keeper', PW, 'user', tenantId);
  for (const siteId of Object.values(SITE)) {
    await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
    await admin.userSite.create({ data: { tenantId, userId: k.id, siteId, permissions: rolePermissions('timekeeper', MODULE_KEYS) } });
  }
  hr = call(await signIn(app, 't_acstf_hr', PW));
  keeper = call(await signIn(app, 't_acstf_keeper', PW));
});
afterAll(async () => { await dropCompany('T_ACSTF'); await admin.$disconnect(); });

describe('acceptance test 4: dynamic leave policy', () => {
  it('paid leave goes from 4 to 6 days a month from 1 May: six days of leave cost 2 days in April, nothing in May', async () => {
    const e = await staff('S01', 60000);
    await month(e, 'S01', '2026-04-01', '2026-05-31');
    // HR changes the rule on the Rules page, then enters the leave: each leave is split into paid and unpaid days when approved.
    expect((await rule('leave.monthly', { days: 6 }, '2026-05-01')).status).toBe(201);
    await leave(e, '2026-04-06', '2026-04-11');
    await leave(e, '2026-05-04', '2026-05-09');
    const april = await finalize(data(await payroll('S01', '2026-04-15')));
    const x = await item(april, e);
    // 60,000 ÷ 30 = 2,000 a day; 6 days of leave, 4 paid: 2 × 2,000 taken.
    expect(taken(x).map(([, q, r, a]) => [q, r, a])).toEqual([[2, 2000, 4000]]);
    expect(x).toMatchObject({ gross: 60000, deductions: 4000, net: 56000 });
    const may = await finalize(data(await payroll('S01', '2026-05-15')));
    const y = await item(may, e);
    expect(taken(y)).toEqual([]);
    expect(y).toMatchObject({ gross: 60000, deductions: 0, net: 60000 });
    // The April payroll stays as it was.
    expect(await item(april, e)).toMatchObject({ deductions: 4000, net: 56000 });
  });
});

describe('acceptance test 5: dynamic salary divisor', () => {
  it('from 30 to the days in the month from 1 February: one absent day is 2,000 in January, 60,000 ÷ 28 in February, ÷ 31 in March', async () => {
    const e = await staff('S02', 60000);
    await month(e, 'S02', '2026-01-01', '2026-03-31', { '2026-01-14': 'A', '2026-02-11': 'A', '2026-03-11': 'A' });
    // For this site only: the company's April payroll (test 4) is finalized, so a company-wide change from February is refused.
    expect((await rule('staff.divisor', { how: 'calendar' }, '2026-02-01')).status).toBe(409);
    expect((await rule('staff.divisor', { how: 'calendar' }, '2026-02-01', 'S02')).status).toBe(201);
    const rates: number[] = [], amounts: number[] = [], nets: number[] = [];
    for (const day of ['2026-01-15', '2026-02-15', '2026-03-15']) {
      const r = await finalize(data(await payroll('S02', day)));
      const x = await item(r, e);
      const absent = x.lines.find((l) => l.code === 'absence')!;
      expect(absent.quantity).toBe(1);
      rates.push(absent.rate!); amounts.push(absent.amount);
      nets.push(x.net);
    }
    // 60,000 ÷ 30 = 2,000; ÷ 28 = 2,142.8571 (2,142.86 taken); ÷ 31 = 1,935.4839 (1,935.48 taken). Net is rounded to whole rupees by the company's rounding rule.
    expect(rates).toEqual([2000, 2142.8571, 1935.4839]);
    expect(amounts).toEqual([2000, 2142.86, 1935.48]);
    expect(nets).toEqual([58000, 57857, 58065]);
  });
});

describe('acceptance test 8: medical leave', () => {
  let e = '';
  it('a timekeeper reports medical leave; HR is told, approves it, and the payroll pays it while medical.pay says it is paid', async () => {
    e = await staff('S03', 60000);
    await month(e, 'S03', '2026-06-01', '2026-07-31');
    const reported = data<{ id: string; state: string }>(await keeper.post('/medical-leave', { employeeId: e, from: '2026-06-09', to: '2026-06-10', note: 'Fever, the doctor says rest' }));
    expect(reported.state).toBe('pending');
    const told = await admin.notification.findMany({ where: { tenantId, kind: 'medical.reported', userId: hrUser } });
    expect(told).toHaveLength(1);
    expect((await keeper.post('/medical-leave/decide', { ids: [reported.id], approve: true })).status).toBe(403);
    data(await hr.post('/medical-leave/decide', { ids: [reported.id], approve: true }));
    const june = await finalize(data(await payroll('S03', '2026-06-15')));
    const x = await item(june, e);
    // Staff start with medical leave paid, 8 days a year: the two days are paid, nothing is taken.
    expect(x.days.filter((d) => d.date === '2026-06-09' || d.date === '2026-06-10').map((d) => d.part)).toEqual([1, 1]);
    expect(x).toMatchObject({ deductions: 0, net: 60000 });
  });

  it('medical leave made unpaid from 1 July: two days of medical leave in July are taken at the salary of a day', async () => {
    expect((await rule('medical.pay', { how: 'unpaid' }, '2026-07-01')).status).toBe(201);
    const reported = data<{ id: string }>(await keeper.post('/medical-leave', { employeeId: e, from: '2026-07-07', to: '2026-07-08', note: 'Back pain' }));
    data(await hr.post('/medical-leave/decide', { ids: [reported.id], approve: true }));
    const july = await finalize(data(await payroll('S03', '2026-07-15')));
    const x = await item(july, e);
    expect(taken(x)).toEqual([['unpaidMedical', 2, 2000, 4000]]);
    expect(x).toMatchObject({ gross: 60000, deductions: 4000, net: 56000 });
  });
});
