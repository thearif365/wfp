import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { countedDates, leaveMonths, MODULE_KEYS, planPaidLeave, rolePermissions, type BalancePage, type LeaveDate, type LeavePreview, type LeaveRow, type LeaveRegisterPage, type LeaveMonthIn, type Sheet } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

const app = createApp();
const PW = 'Lv#12345';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
  put: (p: string, b: object) => request(app).put(`/api/v1${p}`).set('Authorization', auth).send(b),
});
type Client = ReturnType<typeof call>;
const message = (r: request.Response) => r.body.error?.message as string;

// March 2026: the 1st, 8th, 15th, 22nd and 29th are Sundays, the weekly holiday unless a rule says otherwise.
let tenantId = '', A = '', B = '', clerk = '';
let hr: Client, officer: Client, keeper: Client, hrB: Client, boss: Client, stranger: Client;
const S: Record<string, string> = {};
let n = 0;

async function person(siteId = A, category = 'staff', from = '2026-01-01') {
  n += 1;
  return (await admin.employee.create({ data: {
    tenantId, number: `L-${String(n).padStart(3, '0')}`, category, name: `Person ${n}`, designationId: clerk, joiningDate: new Date(from),
    assignments: { create: [{ siteId, fromDate: new Date(from) }] }, pay: { create: [{ fromDate: new Date(from), amount: 60000, setBy: 'Test' }] },
  } })).id;
}
const rule = (key: string, value: object, more: object = {}) => admin.rule.create({ data: {
  tenantId, key, value, before: {}, fromDate: new Date('2020-01-01'), status: 'active', reason: 'x', createdBy: 'Test', createdById: tenantId, ...more,
} });
const ask = (c: Client, employeeId: string, from: string, to: string, code = 'PL', reason = 'Family wedding') => c.post('/leave', { employeeId, statusId: S[code], from, to, reason });
const marks = async (employeeId: string) => (await admin.attendanceEntry.findMany({ where: { employeeId }, include: { status: true }, orderBy: { date: 'asc' } }))
  .map((e) => `${e.date.toISOString().slice(0, 10)} ${e.status.code}${e.leaveId ? ' leave' : ''}`);
const sheet = async (c: Client, date: string, siteId = A, category = 'staff') => (await c.get(`/attendance/register?siteId=${siteId}&date=${date}&category=${category}`)).body.data as Sheet;
/** Everybody on a sheet marked present, then changes. */
const save = async (c: Client, date: string, o: { submit?: boolean; change?: Record<string, object>; mark?: string } = {}) => {
  const s = await sheet(c, date);
  return c.put('/attendance/register', { siteId: A, date, category: 'staff', version: s.version, submit: o.submit ?? false,
    entries: s.people.map((p) => ({ employeeId: p.id, statusId: S[o.mark ?? 'P'], ...o.change?.[p.id] })) });
};

beforeAll(async () => {
  const co = await makeCompany('T_LVE', MODULE_KEYS), foreign = await makeCompany('T_LVE2', MODULE_KEYS);
  tenantId = co.company.id;
  for (const c of [co, foreign]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  clerk = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  const user = async (id: string, role: string, sites: string[], tenant = tenantId) => {
    const u = await makeUser(`t_lve_${id}`, PW, 'user', tenant);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId: tenant, userId: u.id, siteId, permissions: rolePermissions(role, MODULE_KEYS) } });
  };
  await user('hr', 'hr-manager', [A, B]);
  await user('officer', 'hr-officer', [A]);
  await user('keeper', 'timekeeper', [A]);
  await user('hrb', 'hr-officer', [B]);
  await user('boss', 'management', [A, B]);
  await user('stranger', 'hr-manager', [foreign.site.id], foreign.company.id);
  const all = await Promise.all(['hr', 'officer', 'keeper', 'hrb', 'boss', 'stranger'].map((u) => signIn(app, `t_lve_${u}`, PW)));
  [hr, officer, keeper, hrB, boss, stranger] = all.map(call) as [Client, Client, Client, Client, Client, Client];
});
beforeEach(async () => {
  n = 0;
  await admin.notification.deleteMany({ where: { tenantId } });
  await admin.attendanceEntry.deleteMany({ where: { tenantId } });
  await admin.attendanceDay.deleteMany({ where: { tenantId } });
  await admin.leaveRequest.deleteMany({ where: { tenantId } });
  await admin.leaveAdjustment.deleteMany({ where: { tenantId } });
  await admin.employee.deleteMany({ where: { tenantId } });
  await admin.rule.deleteMany({ where: { tenantId } });
});
afterAll(async () => { await dropCompany('T_LVE'); await dropCompany('T_LVE2'); await admin.$disconnect(); });

describe('the balance, worked out month by month', () => {
  const m = (month: string, used: number, more: Partial<LeaveMonthIn> = {}): LeaveMonthIn => ({ month, allowance: 4, unused: { how: 'expires' }, extra: 'unpaid', used, change: 0, opening: null, ...more });
  it('unused leave expires, or carries forward with or without a limit', () => {
    expect(leaveMonths([m('2026-01', 1), m('2026-02', 0)]).map((x) => [x.carried, x.left])).toEqual([[0, 3], [0, 4]]);
    const carry = { unused: { how: 'carry', limited: false } };
    expect(leaveMonths([m('2026-01', 1, carry), m('2026-02', 0, carry), m('2026-03', 2, carry)]).map((x) => x.left)).toEqual([3, 7, 9]);
    const most = { unused: { how: 'carry', limited: true, most: 2 } };
    expect(leaveMonths([m('2026-01', 0, most), m('2026-02', 0, most)]).map((x) => [x.carried, x.left])).toEqual([[0, 4], [2, 6]]);
  });
  it('more than there was: taken from next month only where the rule says so', () => {
    expect(leaveMonths([m('2026-01', 6, { extra: 'next' }), m('2026-02', 0)]).map((x) => [x.left, x.next])).toEqual([[-2, -2], [2, 0]]);
    expect(leaveMonths([m('2026-01', 6), m('2026-02', 0)]).map((x) => x.left)).toEqual([-2, 4]);
  });
  it('an opening balance and changes by HR', () => {
    const carry = { unused: { how: 'carry', limited: false } };
    const r = leaveMonths([m('2026-01', 0, { ...carry, opening: 10 }), m('2026-02', 1, { ...carry, change: -2.5 })]);
    expect(r.map((x) => [x.carried, x.left, x.opening])).toEqual([[10, 14, true], [14, 14.5, false]]);
  });
  it('holidays inside a leave: not counted, only between days of leave, or always', () => {
    const days = (how: string) => [['2026-03-07', false], ['2026-03-08', true], ['2026-03-09', false], ['2026-03-15', true]].map(([date, holiday]) => ({ date: date as string, holiday: holiday as boolean, how }));
    expect(countedDates(days('no'))).toEqual(['2026-03-07', '2026-03-09']);
    expect(countedDates(days('sandwich'))).toEqual(['2026-03-07', '2026-03-08', '2026-03-09']);
    expect(countedDates(days('all'))).toEqual(['2026-03-07', '2026-03-08', '2026-03-09', '2026-03-15']);
  });
  it('which days of a paid leave are paid, as leave.extra says', () => {
    const six = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07'];
    expect(planPaidLeave([m('2026-03', 1)], six, () => 4)).toEqual({ paid: six.slice(0, 3), unpaid: six.slice(3), short: null });
    expect(planPaidLeave([m('2026-03', 1, { extra: 'refused' })], six, () => 4).short).toEqual({ month: '2026-03', left: 3, extra: 'refused' });
    expect(planPaidLeave([m('2026-03', 0, { extra: 'next' })], six, () => 4)).toEqual({ paid: six, unpaid: [], short: null });
    expect(planPaidLeave([m('2026-03', 0, { extra: 'next' })], six, () => 1).short?.extra).toBe('next');
    // Two months: what the first takes, the second no longer carries.
    const carry = { unused: { how: 'carry', limited: false }, extra: 'refused' };
    expect(planPaidLeave([m('2026-03', 0, carry), m('2026-04', 0, carry)], ['2026-03-30', '2026-03-31', '2026-04-01'], () => 4).paid.length).toBe(3);
  });
});

describe('asking for leave and deciding', () => {
  it('HR asks and it counts at once; the days are on the register, holidays left out', async () => {
    const p = await person();
    const pre = (await hr.post('/leave/preview', { employeeId: p, statusId: S.PL, from: '2026-03-06', to: '2026-03-09' })).body.data as LeavePreview;
    expect([pre.counted, pre.paid, pre.unpaid, pre.left, pre.problem]).toEqual([3, 3, 0, 4, null]);
    expect(pre.days.find((d) => d.date === '2026-03-08')).toMatchObject({ counted: false, holiday: 'Weekly holiday' });
    const r = await ask(hr, p, '2026-03-06', '2026-03-09');
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ state: 'approved', days: 3, own: true });
    expect(await marks(p)).toEqual(['2026-03-06 PL leave', '2026-03-07 PL leave', '2026-03-09 PL leave']);
    // The register was started where there was no sheet.
    expect((await sheet(hr, '2026-03-06')).people.find((x) => x.id === p)?.leave).toEqual({ fixed: false });
    const log = await admin.auditLog.findFirst({ where: { tenantId, entity: 'leave', recordId: r.body.data.id } });
    expect(log?.action).toBe('approve');
  });

  it('holidays count as the rule says', async () => {
    await rule('leave.holidays', { how: 'sandwich' });
    const p = await person();
    expect((await ask(hr, p, '2026-03-06', '2026-03-09')).body.data.days).toBe(4);
    const q = await person();
    expect((await ask(hr, q, '2026-03-08', '2026-03-09')).body.data.days).toBe(1); // a holiday at the start has no leave before it
    await admin.rule.deleteMany({ where: { tenantId } });
    await rule('leave.holidays', { how: 'all' });
    const r = await person();
    expect((await ask(hr, r, '2026-03-08', '2026-03-09')).body.data.days).toBe(2);
    expect((await ask(hr, await person(), '2026-03-08', '2026-03-08')).body.data.days).toBe(1);
  });

  it('across the end of a month, for somebody who never had leave: each month gives its own days', async () => {
    const p = await person();
    const pre = (await hr.post('/leave/preview', { employeeId: p, statusId: S.PL, from: '2026-03-30', to: '2026-04-02' })).body.data as LeavePreview;
    expect([pre.counted, pre.paid, pre.unpaid, pre.left, pre.problem]).toEqual([4, 4, 0, 4, null]);
    expect((await ask(hr, p, '2026-03-30', '2026-04-02')).status).toBe(201);
    expect(await marks(p)).toEqual(['2026-03-30 PL leave', '2026-03-31 PL leave', '2026-04-01 PL leave', '2026-04-02 PL leave']);
  });

  it('only holidays: nothing to take', async () => {
    const p = await person();
    const r = await ask(hr, p, '2026-03-08', '2026-03-08');
    expect(r.status).toBe(400);
    expect(message(r)).toMatch(/all holidays/);
  });

  it('above the allowance: unpaid, refused, or taken from next month', async () => {
    const p = await person();
    const r = await ask(hr, p, '2026-03-02', '2026-03-07');
    expect(r.body.data).toMatchObject({ days: 6, unpaidDays: 2 });
    expect(await marks(p)).toEqual(['2026-03-02 PL leave', '2026-03-03 PL leave', '2026-03-04 PL leave', '2026-03-05 PL leave', '2026-03-06 UL leave', '2026-03-07 UL leave']);

    await rule('leave.extra', { how: 'refused' });
    const q = await person();
    const no = await ask(hr, q, '2026-03-02', '2026-03-07');
    expect(no.status).toBe(400);
    expect(message(no)).toBe('Only 4 days of paid leave are left in March 2026.');

    await admin.rule.deleteMany({ where: { tenantId } });
    await rule('leave.extra', { how: 'next' });
    const x = await person();
    expect((await ask(hr, x, '2026-03-02', '2026-03-07')).body.data).toMatchObject({ days: 6, unpaidDays: 0 });
    const april = (await hr.get('/leave/balances?month=2026-04')).body.data as BalancePage;
    expect(april.rows.find((b) => b.employee.id === x)).toMatchObject({ carried: -2, allowance: 4, left: 2 });
  });

  it('unpaid leave needs no balance; labor has no paid leave unless a rule gives it', async () => {
    const w = await person(A, 'labor');
    expect((await ask(hr, w, '2026-03-02', '2026-03-03', 'UL')).body.data).toMatchObject({ state: 'approved', days: 2, unpaidDays: 0 });
    const v = await person(A, 'labor');
    expect((await ask(hr, v, '2026-03-02', '2026-03-02')).body.data.unpaidDays).toBe(1);
    expect(await marks(v)).toEqual(['2026-03-02 UL leave']);
  });

  it('refuses overlaps, days before joining, and a kind that is not leave', async () => {
    const p = await person(A, 'staff', '2026-03-04');
    expect(message(await ask(hr, p, '2026-03-02', '2026-03-05'))).toMatch(/joined on/);
    await ask(hr, p, '2026-03-05', '2026-03-06');
    expect(message(await ask(hr, p, '2026-03-06', '2026-03-07'))).toMatch(/already has leave/);
    expect((await ask(hr, p, '2026-03-10', '2026-03-10', 'P')).status).toBe(400);
  });

  it('needs approval: someone else approves when own.leave says no; the decision is logged', async () => {
    await rule('own.leave', { yes: false });
    const p = await person();
    const r = await ask(officer, p, '2026-03-10', '2026-03-11');
    expect(r.body.data).toMatchObject({ state: 'pending', mayDecide: true, needsOther: true, mayCancel: true });
    expect(await marks(p)).toEqual([]);
    expect((await officer.post('/leave/decide', { ids: [r.body.data.id], approve: true })).status).toBe(403);
    const ok = await hr.post('/leave/decide', { ids: [r.body.data.id], approve: true });
    expect(ok.body.data[0]).toMatchObject({ state: 'approved', decidedBy: expect.any(String), own: false });
    expect(await marks(p)).toHaveLength(2);
    expect((await hr.post('/leave/decide', { ids: [r.body.data.id], approve: false })).status).toBe(409);

    const q = await person();
    const t = await ask(officer, q, '2026-03-12', '2026-03-12');
    const no = await hr.post('/leave/decide', { ids: [t.body.data.id], approve: false, note: 'Busy week' });
    expect(no.body.data[0]).toMatchObject({ state: 'refused', note: 'Busy week' });
    expect(await marks(q)).toEqual([]);
  });

  it('leave.approval no: it counts at once for whoever may ask', async () => {
    await rule('leave.approval', { yes: false });
    await rule('own.leave', { yes: false });
    const p = await person();
    expect((await ask(officer, p, '2026-03-10', '2026-03-10')).body.data.state).toBe('approved');
  });

  it('withdrawing a request, and cancelling approved leave puts back what it replaced', async () => {
    await rule('own.leave', { yes: false });
    const p = await person();
    const t = await ask(officer, p, '2026-03-10', '2026-03-10');
    expect((await officer.post(`/leave/${t.body.data.id}/cancel`)).body.data.state).toBe('cancelled');

    await admin.rule.deleteMany({ where: { tenantId } });
    const q = await person();
    expect((await save(hr, '2026-03-16', { submit: true })).status).toBe(200); // q and p present, sheet locked
    const r = await ask(hr, q, '2026-03-16', '2026-03-17');
    expect((r.body.data as LeaveRow).dates.map((d: LeaveDate) => [d.date, d.code, d.was?.code ?? null])).toEqual([['2026-03-16', 'PL', 'P'], ['2026-03-17', 'PL', null]]);
    const log = await admin.auditLog.findFirst({ where: { tenantId, entity: 'leave', recordId: r.body.data.id } });
    expect((log?.after as { replaced: string[] }).replaced).toEqual(['2026-03-16: P, 8 h']);
    const back = await hr.post(`/leave/${r.body.data.id}/cancel`, { reason: 'Came to work after all' });
    expect(back.body.data).toMatchObject({ state: 'cancelled', note: 'Came to work after all' });
    expect(await marks(q)).toEqual(['2026-03-16 P']);
    // The sheet of the 17th only held the leave: it is gone.
    expect(await admin.attendanceDay.count({ where: { tenantId, date: new Date('2026-03-17') } })).toBe(0);
    expect((await hr.post(`/leave/${r.body.data.id}/cancel`)).status).toBe(409);
  });

  it('leave.overMarks: whoever approves must correct marked days first', async () => {
    await rule('leave.overMarks', { how: 'correct' });
    const p = await person();
    await save(hr, '2026-03-16', { submit: true });
    const r = await ask(hr, p, '2026-03-16', '2026-03-17');
    expect(r.status).toBe(409);
    expect(message(r)).toMatch(/already marked on 16\/03\/2026\. Correct that day on the register first/);
  });
});

describe('the register and leave', () => {
  it('fixed for the timekeeper; people who may change leave can change it, and the leave is shorter', async () => {
    const p = await person(), other = await person();
    const t = await ask(hr, p, '2026-03-16', '2026-03-17');
    const s = await sheet(keeper, '2026-03-16');
    expect(s.people.find((x) => x.id === p)?.leave).toEqual({ fixed: true });
    const no = await save(keeper, '2026-03-16'); // marks p present too
    expect(no.status).toBe(400);
    expect(message(no)).toBe(`${s.people.find((x) => x.id === p)!.name} is on leave on this day. Ask HR to change the leave.`);
    // Leaving the leave line as it is works.
    expect((await save(keeper, '2026-03-16', { change: { [p]: { statusId: S.PL } } })).status).toBe(200);
    expect(await marks(other)).toEqual(['2026-03-16 P']);
    // HR changes it: the leave loses that day.
    expect((await save(hr, '2026-03-16', { change: { [p]: { statusId: S.A } } })).status).toBe(200);
    const after = await admin.leaveRequest.findUniqueOrThrow({ where: { id: t.body.data.id } });
    expect([Number(after.days), (after.dates as unknown as LeaveDate[]).map((d) => d.date)]).toEqual([1, ['2026-03-17']]);
    expect(await admin.auditLog.count({ where: { tenantId, entity: 'leave', action: 'shorten', recordId: t.body.data.id } })).toBe(1);
  });

  it('leave.fixed no: the timekeeper can change it', async () => {
    await rule('leave.fixed', { yes: false });
    const p = await person();
    const t = await ask(hr, p, '2026-03-16', '2026-03-16');
    expect((await sheet(keeper, '2026-03-16')).people.find((x) => x.id === p)?.leave).toEqual({ fixed: false });
    expect((await save(keeper, '2026-03-16')).status).toBe(200);
    expect(await marks(p)).toEqual(['2026-03-16 P']);
    expect(Number((await admin.leaveRequest.findUniqueOrThrow({ where: { id: t.body.data.id } })).days)).toBe(0);
    // HR is told: the approvers of the site, not management, not the timekeeper.
    const told = await admin.notification.findMany({ where: { tenantId, kind: 'leave.shortened' }, include: { user: true } });
    expect(told.map((x) => x.user.loginId).sort()).toEqual(['t_lve_hr', 't_lve_officer']);
    expect(told[0]).toMatchObject({ link: `/leave?status=approved&open=${t.body.data.id}`, data: { medical: false, dates: ['2026-03-16'], by: 'Test t_lve_keeper', site: 'Canal Road' } });
  });

  it('a correction on a locked day of leave is refused for the timekeeper', async () => {
    const p = await person();
    await save(hr, '2026-03-16', { submit: true });
    await ask(hr, p, '2026-03-16', '2026-03-16');
    const r = await keeper.post('/attendance/corrections', { siteId: A, date: '2026-03-16', category: 'staff', employeeId: p, statusId: S.P, reason: 'Came' });
    expect(r.status).toBe(400);
    expect(message(r)).toMatch(/is on leave on this day/);
  });
});

describe('the leave register', () => {
  it('per person for a period: the days of each kind, paid leave left; only the sites one sees', async () => {
    const p = await person(), q = await person(B), lab = await person(A, 'labor');
    expect((await ask(hr, p, '2026-03-02', '2026-03-03')).status).toBe(201);
    expect((await ask(hr, p, '2026-03-04', '2026-03-04', 'UL')).status).toBe(201);
    expect((await ask(hr, q, '2026-03-05', '2026-03-05')).status).toBe(201);
    expect((await ask(hr, lab, '2026-03-05', '2026-03-05', 'UL')).status).toBe(201);
    const get = async (c: Client, more = '', from = '2026-03-01', to = '2026-03-31') => (await c.get(`/leave/register?from=${from}&to=${to}${more}`)).body.data as LeaveRegisterPage;
    const march = await get(hr);
    expect(march.kinds.map((k) => [k.code, k.paid])).toEqual(expect.arrayContaining([['PL', true], ['UL', false]]));
    expect(march.rows.map((x) => [x.employee.name, x.site.name, x.days, x.paid, x.unpaid, x.left])).toEqual([
      ['Person 1', 'Canal Road', { PL: 2, UL: 1 }, 2, 1, 2], ['Person 2', 'Mall Road', { PL: 1 }, 1, 0, 3], ['Person 3', 'Canal Road', { UL: 1 }, 0, 1, 0]]);
    expect(march.totals).toEqual({ days: { PL: 3, UL: 2 }, paid: 3, unpaid: 2 });
    expect((await get(officer)).rows.map((x) => x.employee.name)).toEqual(['Person 1', 'Person 3']);
    expect((await get(hr, `&siteId=${B}`)).rows.map((x) => x.employee.name)).toEqual(['Person 2']);
    expect((await get(hr, '&category=labor')).rows.map((x) => x.employee.name)).toEqual(['Person 3']);
    expect((await get(hr, '&q=L-001')).rows.map((x) => x.employee.name)).toEqual(['Person 1']);
    expect((await get(hr, '', '2026-03-03', '2026-03-04')).rows[0]).toMatchObject({ days: { PL: 1, UL: 1 } });
    expect((await get(boss)).rows).toHaveLength(3);
    expect((await keeper.get('/leave/register?from=2026-03-01&to=2026-03-31')).status).toBe(403);
    expect((await get(stranger)).rows).toEqual([]);
    expect((await hr.get('/leave/register?from=2026-03-01')).status).toBe(400);
    expect(message(await hr.get('/leave/register?from=2026-03-31&to=2026-03-01'))).toMatch(/first day/i);
  });
});

describe('balances and HR changes to them', () => {
  it('shows the month; an opening balance and a change count', async () => {
    const p = await person();
    await ask(hr, p, '2026-03-02', '2026-03-03');
    const march = (await hr.get('/leave/balances?month=2026-03')).body.data as BalancePage;
    expect(march.rows.find((b) => b.employee.id === p)).toMatchObject({ carried: 0, allowance: 4, used: 2, left: 2 });
    expect((await hr.post('/leave/adjustments', { employeeId: p, month: '2026-03', kind: 'opening', days: 10, reason: 'From the old register' })).status).toBe(201);
    expect((await hr.post('/leave/adjustments', { employeeId: p, month: '2026-03', kind: 'change', days: -1, reason: 'Taken in error' })).status).toBe(201);
    const again = (await hr.get('/leave/balances?month=2026-03')).body.data as BalancePage;
    expect(again.rows.find((b) => b.employee.id === p)).toMatchObject({ carried: 10, change: -1, left: 11, opening: true });
    const mine = (await hr.get(`/leave/balances/${p}?month=2026-03`)).body.data;
    expect(mine.adjustments).toHaveLength(2);
    expect(mine.mayAdjust).toBe(true);
    expect((await boss.post('/leave/adjustments', { employeeId: p, month: '2026-03', kind: 'change', days: 1, reason: 'x' })).status).toBe(403);
  });
  it('a rule change for April counts from April', async () => {
    await rule('leave.monthly', { days: 6 }, { fromDate: new Date('2026-04-01') });
    const p = await person();
    await ask(hr, p, '2026-03-02', '2026-03-02');
    const april = (await hr.get('/leave/balances?month=2026-04')).body.data as BalancePage;
    expect(april.rows.find((b) => b.employee.id === p)).toMatchObject({ allowance: 6, left: 6 });
  });
});

describe('who sees what', () => {
  it('a timekeeper has no leave; another site and another company see nothing', async () => {
    const p = await person();
    const t = await ask(hr, p, '2026-03-10', '2026-03-10');
    expect((await keeper.get('/leave')).status).toBe(403);
    expect((await ask(keeper, p, '2026-03-11', '2026-03-11')).status).toBe(403);
    expect(((await hrB.get('/leave')).body.data as { rows: LeaveRow[] }).rows).toEqual([]);
    expect((await ask(hrB, p, '2026-03-12', '2026-03-12')).status).toBe(404);
    expect((await hrB.post(`/leave/${t.body.data.id}/cancel`)).status).toBe(404);
    expect(((await hrB.get('/leave/balances?month=2026-03')).body.data as BalancePage).rows).toEqual([]);
    expect((await hrB.get(`/leave/balances/${p}?month=2026-03`)).status).toBe(404);
    expect(((await stranger.get('/leave?status=all')).body.data as { rows: LeaveRow[] }).rows).toEqual([]);
    expect((await stranger.post('/leave/decide', { ids: [t.body.data.id], approve: false })).status).toBe(404);
    // Management looks, and cannot ask.
    expect(((await boss.get('/leave')).body.data as { rows: LeaveRow[] }).rows).toHaveLength(1);
    expect((await ask(boss, p, '2026-03-12', '2026-03-12')).status).toBe(403);
    const q = await person(B);
    expect((await ask(hrB, q, '2026-03-12', '2026-03-12')).status).toBe(201);
  });
});
