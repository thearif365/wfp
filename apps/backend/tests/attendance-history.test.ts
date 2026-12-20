import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, MODULE_KEYS, monthTotals, rolePermissions, todayIn, type MonthDay, type MonthPerson, type PendingRow, type SheetRow } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// Attendance history (sheets, and a month by person) and the days that were never sent.
const app = createApp();
const PW = 'Ah#12345';
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);
const date = (s: string) => new Date(`${s}T00:00:00Z`);
type Get = (path: string) => Promise<request.Response>;
let tenantId = '', projectId = '', A = '', B = '', mason = '', n = 0;
let keeper: Get, hr: Get, stranger: Get, nobody: Get;
const S: Record<string, string> = {};

async function person(o: { siteId?: string; category?: string; from?: string; name?: string } = {}) {
  n += 1;
  const from = date(o.from ?? day(-400));
  return (await admin.employee.create({ data: {
    tenantId, number: `H-${String(n).padStart(3, '0')}`, category: o.category ?? 'labor', name: o.name ?? `Worker ${n}`, designationId: mason, joiningDate: from, assignments: { create: [{ siteId: o.siteId ?? A, fromDate: from }] },
  } })).id;
}
/** A sheet as it lies in the database. */
async function sheet(on: string, marks: Record<string, [code: string, overtime?: number, status?: string]>, o: { siteId?: string; category?: string; draft?: boolean; more?: object } = {}) {
  const at = new Date(Date.now() - 60_000);
  const d = await admin.attendanceDay.create({ data: { tenantId, siteId: o.siteId ?? A, date: date(on), category: o.category ?? 'labor', ...(o.draft ? {} : { status: 'submitted', submittedBy: 'Keeper One', submittedById: tenantId, submittedAt: at, lockedAt: at }), ...o.more } });
  for (const [employeeId, [code, overtime = 0, status]] of Object.entries(marks)) {
    await admin.attendanceEntry.create({ data: { tenantId, dayId: d.id, date: d.date, employeeId, statusId: S[code]!, hours: code === 'P' ? 8 : code === 'HD' ? 4 : 0, overtime, overtimeStatus: status ?? (overtime ? 'pending' : 'none') } });
  }
  return d.id;
}
const rule = (key: string, value: object, at: object = {}) => admin.rule.create({ data: { tenantId, key, value, before: {}, fromDate: date('2020-01-01'), status: 'active', reason: 'x', createdBy: 'Test', createdById: tenantId, ...at } });

beforeAll(async () => {
  const co = await makeCompany('T_ATH', MODULE_KEYS), foreign = await makeCompany('T_ATH2', MODULE_KEYS);
  tenantId = co.company.id;
  for (const c of [co, foreign]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  await admin.site.update({ where: { id: co.site.id }, data: { isActive: false } });
  mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  const user = async (id: string, role: string, sites: string[], tenant = tenantId) => {
    const u = await makeUser(`t_ath_${id}`, PW, 'user', tenant);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId: tenant, userId: u.id, siteId, permissions: rolePermissions(role, MODULE_KEYS) } });
    return u.id;
  };
  const k = await user('keeper', 'timekeeper', [A]);
  await user('hr', 'hr-manager', [A, B]); await user('stranger', 'hr-manager', [foreign.site.id], foreign.company.id); await user('nobody', 'timekeeper', []);
  await admin.sitePerson.create({ data: { tenantId, siteId: A, role: 'timekeeper', userId: k, name: 'Keeper One', phone: '0300-1111111', fromDate: date('2026-01-01') } });
  await admin.sitePerson.create({ data: { tenantId, siteId: A, role: 'timekeeper', name: 'Gone Keeper', fromDate: date('2025-01-01'), toDate: date('2025-12-31') } });
  [keeper, hr, stranger, nobody] = (await Promise.all(['keeper', 'hr', 'stranger', 'nobody'].map((u) => signIn(app, `t_ath_${u}`, PW)))).map((auth) => (p: string) => request(app).get(`/api/v1/attendance${p}`).set('Authorization', auth).then((r) => r)) as [Get, Get, Get, Get];
});
beforeEach(async () => {
  await admin.attendanceCorrection.deleteMany({ where: { tenantId } });
  await admin.attendanceDay.deleteMany({ where: { tenantId } });
  await admin.employee.deleteMany({ where: { tenantId } });
  await admin.rule.deleteMany({ where: { tenantId } });
  await admin.publicHoliday.deleteMany({ where: { tenantId } });
  await rule('week.holidays', { days: [] }); // so a test does not depend on the weekday it runs on
});
afterAll(async () => { await dropCompany('T_ATH'); await dropCompany('T_ATH2'); await admin.$disconnect(); });

const days = async (g: Get, q = '') => (await g(`/days${q}`)).body.data as { total: number; rows: SheetRow[] };

describe('the sheets already entered', () => {
  it('counts each one by meaning, and adds up the overtime that was not refused', async () => {
    const [a, b, c, d] = [await person(), await person(), await person(), await person()];
    await sheet(day(-1), { [a]: ['P', 2, 'approved'], [b]: ['P', 1.5], [c]: ['A'], [d]: ['P', 3, 'refused'] });
    await admin.attendanceCorrection.create({ data: { tenantId, siteId: A, employeeId: a, date: date(day(-1)), category: 'labor', newStatusId: S.P!, newHours: 8, reason: 'x', status: 'approved', requestedBy: 'x', requestedById: tenantId, decidedBy: 'x', decidedById: tenantId, decidedAt: new Date() } });
    const { rows } = await days(keeper);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ date: day(-1), category: 'labor', site: { name: 'Canal Road' }, state: 'frozen', people: 4, counts: { present: 3, absent: 1 }, overtime: 3.5, overtimeWaiting: 1.5, corrected: 1, submittedBy: 'Keeper One' });
  });

  it('filters by what became of it, by dates, site and category, the newest first', async () => {
    const a = await person(), staff = await person({ category: 'staff' }), far = await person({ siteId: B });
    const soon = new Date(Date.now() + 3_600_000);
    await sheet(day(-4), { [a]: ['P'] }, { more: { late: true } });
    await sheet(day(-3), { [a]: ['P'] }, { more: { lockedAt: soon } });
    await sheet(day(-2), { [a]: ['P'] }, { more: { lockedAt: null, approval: 'waiting' } });
    await sheet(day(-1), { [a]: ['P'] }, { draft: true });
    await sheet(day(-1), { [staff]: ['P'] }, { category: 'staff' });
    await sheet(day(-1), { [far]: ['P'] }, { siteId: B });
    const on = async (q: string, g = hr) => (await days(g, q)).rows.map((r) => `${r.date} ${r.category} ${r.site.name}`);
    const at = (back: number, category = 'labor', site = 'Canal Road') => `${day(back)} ${category} ${site}`;
    expect(await on('?state=frozen&siteId=' + A)).toEqual([at(-1, 'staff'), at(-4)]);
    expect(await on('?state=submitted')).toEqual([at(-2), at(-3)]);
    expect(await on('?state=waiting')).toEqual([at(-2)]);
    expect(await on('?state=late')).toEqual([at(-4)]);
    expect(await on('?state=draft')).toEqual([at(-1)]);
    expect(await on(`?from=${day(-3)}&to=${day(-2)}`)).toEqual([at(-2), at(-3)]);
    expect(await on('?category=staff')).toEqual([at(-1, 'staff')]);
    expect(await on('?q=mall')).toEqual([at(-1, 'labor', 'Mall Road')]);
    expect(await on(`?siteId=${B}`, keeper)).toEqual([]); // not a site of theirs
    expect((await days(hr, '?pageSize=2&page=2')).rows).toHaveLength(2);
    expect((await days(stranger)).total).toBe(0);
    expect((await nobody('/days')).status).toBe(403);
    expect((await hr('/days?from=2026-02-31')).status).toBe(400);
  });
});

describe('a month by person', () => {
  const month = async (g: Get, q = '', m = '2026-02') => (await g(`/month?month=${m}${q}`)).body.data as { total: number; rows: MonthPerson[]; sites: { id: string }[] };

  it('has one value for each day, with holidays and days elsewhere', async () => {
    const a = await person({ from: '2026-02-03' });
    await rule('week.holidays', { days: [0] }, { siteId: A });
    await admin.publicHoliday.create({ data: { tenantId, name: 'Kashmir Day', fromDate: date('2026-02-05'), toDate: date('2026-02-05') } });
    await sheet('2026-02-03', { [a]: ['P', 2, 'approved'] });
    await sheet('2026-02-04', { [a]: ['HD'] }, { draft: true });
    const { rows } = await month(keeper);
    expect(rows).toHaveLength(1);
    const d = rows[0]!.days;
    expect(d).toHaveLength(28);
    expect(d.slice(0, 2)).toEqual([null, null]); // before they joined
    expect(d[2]).toMatchObject({ siteId: A, off: null, mark: { code: 'P', hours: 8, overtime: 2, overtimeStatus: 'approved', meaning: 'present', draft: false } });
    expect(d[3]!.mark).toMatchObject({ code: 'HD', draft: true });
    expect(d[4]).toEqual({ siteId: A, mark: null, off: 'Kashmir Day' });
    expect(d[7]).toEqual({ siteId: A, mark: null, off: 'Weekly holiday' }); // 8 February 2026, a Sunday
    expect(d[5]).toEqual({ siteId: A, mark: null, off: null });
    expect((await month(keeper, '', '2026-01')).total).toBe(0);
    expect((await hr('/month?month=2026-13')).status).toBe(400);
    expect((await nobody('/month?month=2026-02')).status).toBe(403);
  });

  it('follows a transfer, and hides the days at a site the reader may not see', async () => {
    const a = await person({ from: '2026-01-01', name: 'Moved Man' });
    await admin.assignment.updateMany({ where: { employeeId: a }, data: { toDate: date('2026-02-10') } });
    await admin.assignment.create({ data: { tenantId, employeeId: a, siteId: B, fromDate: date('2026-02-11') } });
    await sheet('2026-02-10', { [a]: ['P'] }); await sheet('2026-02-11', { [a]: ['A'] }, { siteId: B });
    const all = (await month(hr)).rows[0]!.days, part = (await month(keeper)).rows[0]!.days;
    expect([all[9]!.mark!.code, all[10]!.mark!.code, all[10]!.siteId]).toEqual(['P', 'A', B]);
    expect([part[9]!.mark!.code, part[10], part[27]]).toEqual(['P', null, null]);
    expect((await month(keeper)).sites.map((s) => s.id)).toEqual([A]);
    expect((await month(hr, `&siteId=${B}`)).rows[0]!.days[9]).toBeNull();
  });

  it('finds one person, a category or a name, and nobody of another site or company', async () => {
    const a = await person({ name: 'Aslam Khan' }), clerk = await person({ category: 'staff' }), far = await person({ siteId: B });
    expect((await month(hr)).total).toBe(3);
    expect((await month(hr, '&category=staff')).rows.map((p) => p.id)).toEqual([clerk]);
    expect((await month(hr, '&q=aslam')).rows.map((p) => p.id)).toEqual([a]);
    expect((await month(keeper, `&employeeId=${a}`)).rows.map((p) => p.id)).toEqual([a]);
    expect((await month(keeper, `&employeeId=${far}`)).rows).toEqual([]);
    expect((await month(stranger, `&employeeId=${a}`)).rows).toEqual([]);
    expect((await month(hr, '&pageSize=2&page=2')).rows.map((p) => p.id)).toEqual([far]);
  });

  it('adds up', () => {
    const d = (meaning: string, hours = 0, overtime = 0, overtimeStatus = 'none') => ({ siteId: 's', off: null, mark: { code: '', name: '', remarks: null, meaning, hours, overtime, overtimeStatus, draft: false } }) as MonthDay;
    expect(monthTotals([null, { siteId: 's', mark: null, off: 'Weekly holiday' }, d('present', 8, 0.1, 'approved'), d('present', 8, 0.2, 'approved'), d('present', 8, 5, 'refused'), d('half', 4, 1, 'pending'), d('absent'), d('paid_leave'), d('unpaid_leave'), d('medical'), d('holiday')]))
      .toEqual({ present: 3, half: 1, absent: 1, leave: 3, holiday: 1, hours: 28, overtime: 0.3, overtimeWaiting: 1 });
  });
});

describe('days that were not sent', () => {
  const pending = async (g: Get, q = '') => (await g(`/pending${q}`)).body.data as { from: string; to: string; counts: Record<string, number>; total: number; rows: PendingRow[] };
  const short = (rows: PendingRow[]) => rows.map((r) => `${r.date} ${r.category} ${r.site.name} ${r.state} ${r.due}`);

  it('starts with the first day the company entered, and says whom to call', async () => {
    const a = await person(); await person();
    // Nothing was ever entered: only today is asked for.
    expect(short((await pending(hr)).rows)).toEqual([`${day(0)} labor Canal Road new open`]);
    await sheet(day(-3), { [a]: ['P'] }, { draft: true });
    const r = await pending(hr);
    expect(short(r.rows)).toEqual([`${day(0)} labor Canal Road new open`, expect.stringContaining(`${day(-1)} labor Canal Road new`), `${day(-2)} labor Canal Road new overdue`, `${day(-3)} labor Canal Road draft overdue`]);
    expect(r.rows[3]).toMatchObject({ people: 2, marked: 1, deadline: `${day(-2)}T12:00`, timekeepers: [{ name: 'Keeper One', phone: '0300-1111111' }], site: { project: 'Housing' } });
    expect((await pending(keeper)).rows[0]!.timekeepers).toEqual([{ name: 'Keeper One', phone: null }]);
    expect((await pending(stranger)).rows).toEqual([]);
    expect((await nobody('/pending')).status).toBe(403);
  });

  it('a finished sheet is off the list; one that waits for HR or misses somebody is not', async () => {
    const [a, b] = [await person(), await person()], back = (x: number) => ({ from: day(x), to: day(x) });
    const on = async (x: number) => short((await pending(hr, `?${new URLSearchParams(back(x))}`)).rows).map((s) => s.split(' ').slice(-2).join(' '));
    await sheet(day(-6), { [a]: ['P'], [b]: ['P'] });
    await sheet(day(-5), { [a]: ['P'], [b]: ['P'] }, { more: { approval: 'waiting', lockedAt: null } });
    await sheet(day(-4), { [a]: ['P'] });
    await sheet(day(-3), { [a]: ['P'], [b]: ['P'] }, { draft: true, more: { reopenedAt: new Date() } });
    expect([await on(-6), await on(-5), await on(-4), await on(-3)]).toEqual([[], ['waiting hr'], ['people overdue'], ['reopened overdue']]);
    const { counts } = await pending(hr);
    expect(counts.hr).toBe(1);
    expect((await pending(hr, '?due=hr')).rows).toHaveLength(1);
    expect((await pending(hr, '?due=overdue')).total).toBe(counts.overdue);
  });

  it('the rule says which days need a sheet: working days, every day, or none', async () => {
    const a = await person(), b = await person({ siteId: B });
    await sheet(day(-8), { [a]: ['P'] });
    await admin.publicHoliday.create({ data: { tenantId, name: 'Day off', fromDate: date(day(-2)), toDate: date(day(-2)) } });
    const on = async (siteId: string) => (await pending(hr, `?siteId=${siteId}&from=${day(-2)}&to=${day(-2)}`)).total;
    expect(await on(A)).toBe(0);
    await rule('week.holidays', { days: [] }, { employeeId: b });
    expect(await on(B)).toBe(0);
    await rule('attendance.expected', { how: 'all' }, { siteId: A });
    expect([await on(A), await on(B)]).toEqual([1, 0]);
    await rule('attendance.expected', { how: 'none' }, { siteId: B });
    expect((await pending(hr, `?siteId=${B}`)).total).toBe(0); // a site that does not use the register yet
    await sheet(day(-1), { [b]: ['P'] }, { siteId: B, draft: true });
    expect((await pending(hr, `?siteId=${B}`)).total).toBe(1); // but a sheet that was begun must be finished
  });

  it('one person at work is enough to need a sheet on a holiday', async () => {
    const a = await person(), guard = await person();
    await sheet(day(-8), { [a]: ['P'], [guard]: ['P'] });
    const weekday = date(day(-2)).getUTCDay();
    await rule('week.holidays', { days: [weekday] }, { siteId: A });
    const on = async () => (await pending(hr, `?from=${day(-2)}&to=${day(-2)}`)).total;
    expect(await on()).toBe(0);
    await rule('week.holidays', { days: [] }, { employeeId: guard });
    expect(await on()).toBe(1);
  });

  it('follows transfers, leaves out closed sites, and reads the deadline of the site', async () => {
    const a = await person();
    await sheet(day(-8), { [a]: ['P'] });
    await admin.assignment.updateMany({ where: { employeeId: a }, data: { toDate: date(day(-3)) } });
    await admin.assignment.create({ data: { tenantId, employeeId: a, siteId: B, fromDate: date(day(-2)) } });
    const on = async (x: number) => (await pending(hr, `?from=${day(x)}&to=${day(x)}`)).rows.map((r) => r.site.name);
    expect([await on(-3), await on(-2)]).toEqual([['Canal Road'], ['Mall Road']]);
    await rule('attendance.deadline', { days: 5, time: '18:00' }, { siteId: B });
    expect((await pending(hr, `?from=${day(-2)}&to=${day(-2)}`)).rows[0]).toMatchObject({ due: 'open', deadline: `${day(3)}T18:00` });
    await admin.site.update({ where: { id: B }, data: { isActive: false } });
    expect(await on(-2)).toEqual([]);
    await admin.site.update({ where: { id: B }, data: { isActive: true } });
  });

  it('three months at most, never a day to come', async () => {
    await person();
    expect((await hr(`/pending?from=${day(-200)}`)).status).toBe(400);
    const r = await pending(hr, `?to=${day(10)}`);
    expect([r.from, r.to]).toEqual([day(-30), day(0)]);
  });
});
