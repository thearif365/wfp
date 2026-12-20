import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, countedOvertime, entryProblem, lockTime, MODULE_KEYS, nowIn, rolePermissions, sheetDeadline, todayIn, usualHours, type Sheet } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { exportCompany, restoreCompany } from '../src/modules/backups/backups.service';
import { withContext } from '../src/db/prisma';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

const app = createApp();
const PW = 'At#12345';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
  put: (p: string, b: object) => request(app).put(`/api/v1${p}`).set('Authorization', auth).send(b),
  del: (p: string) => request(app).delete(`/api/v1${p}`).set('Authorization', auth),
});
type Client = ReturnType<typeof call>;
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);
const message = (r: request.Response) => r.body.error?.message as string;

let tenantId = '', A = '', B = '', mason = '', ownerId = '';
let keeper: Client, other: Client, hr: Client, officer: Client, boss: Client, stranger: Client, owner: Client;
const S: Record<string, string> = {};
let n = 0;

async function person(siteId = A, category = 'labor', from = -60, name?: string) {
  n += 1;
  return (await admin.employee.create({ data: {
    tenantId, number: `A-${String(n).padStart(3, '0')}`, category, name: name ?? `Worker ${n}`, designationId: mason, joiningDate: new Date(day(from)),
    assignments: { create: [{ siteId, fromDate: new Date(day(from)) }] }, pay: { create: [{ fromDate: new Date(day(from)), amount: 1500, setBy: 'Test' }] },
  } })).id;
}
const rule = (key: string, value: object, more: object = {}) => admin.rule.create({ data: {
  tenantId, key, value, before: {}, fromDate: new Date('2020-01-01'), status: 'active', reason: 'x', createdBy: 'Test', createdById: tenantId, ...more,
} });
const url = (date: string, category = 'labor', siteId = A) => `/attendance/register?siteId=${siteId}&date=${date}&category=${category}`;
const sheet = async (c: Client, date = day(0), category = 'labor', siteId = A) => (await c.get(url(date, category, siteId))).body.data as Sheet;
/** Marks everybody on the sheet, with changes for some. */
const save = async (c: Client, o: { date?: string; submit?: boolean; category?: string; mark?: string; change?: Record<string, object>; version?: number; siteId?: string } = {}) => {
  const date = o.date ?? day(0), category = o.category ?? 'labor', s = await sheet(c, date, category, o.siteId);
  return c.put('/attendance/register', { siteId: o.siteId ?? A, date, category, version: o.version ?? s.version, submit: o.submit ?? false,
    entries: s.people.map((p) => ({ employeeId: p.id, statusId: S[o.mark ?? 'P'], ...o.change?.[p.id] })) });
};

beforeAll(async () => {
  const co = await makeCompany('T_ATT', MODULE_KEYS), foreign = await makeCompany('T_ATT2', MODULE_KEYS);
  tenantId = co.company.id;
  for (const c of [co, foreign]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  const user = async (id: string, role: string, sites: string[], tenant = tenantId) => {
    const u = await makeUser(`t_att_${id}`, PW, 'user', tenant);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId: tenant, userId: u.id, siteId, permissions: rolePermissions(role, MODULE_KEYS) } });
  };
  await user('keeper', 'timekeeper', [A]);
  await user('other', 'timekeeper', [B]);
  await user('hr', 'hr-manager', [A, B]);
  await user('officer', 'hr-officer', [A]);
  await user('boss', 'management', [A, B]);
  await user('stranger', 'hr-manager', [foreign.site.id], foreign.company.id);
  ownerId = (await makeUser('t_att_owner', PW, 'company_owner', tenantId)).id;
  const all = await Promise.all(['keeper', 'other', 'hr', 'officer', 'boss', 'stranger', 'owner'].map((u) => signIn(app, `t_att_${u}`, PW)));
  [keeper, other, hr, officer, boss, stranger, owner] = all.map(call) as [Client, Client, Client, Client, Client, Client, Client];
});
beforeEach(async () => {
  await admin.attendanceDay.deleteMany({ where: { tenantId } });
  await admin.transfer.deleteMany({ where: { tenantId } });
  await admin.employee.deleteMany({ where: { tenantId } });
  await admin.rule.deleteMany({ where: { tenantId } });
  await admin.auditLog.deleteMany({ where: { tenantId, entity: 'attendance' } });
});
afterAll(async () => { await dropCompany('T_ATT'); await dropCompany('T_ATT2'); await admin.$disconnect(); });

describe('what the rules say about one entry', () => {
  const l = { standard: 8, half: true, overtime: 4 };
  it('hours and overtime', () => {
    expect(entryProblem('present', 8, 4, l)).toBeNull();
    expect(entryProblem('present', 0, 0, l)).toBe('noHours');
    expect(entryProblem('present', 9, 0, l)).toBe('tooManyHours');
    expect(entryProblem('present', 8, 4.5, l)).toBe('tooMuchOvertime');
    expect(entryProblem('present', 8, 1, { ...l, overtime: 0 })).toBe('noOvertime');
    expect(entryProblem('present', 8, 17, { ...l, overtime: 24 })).toBe('longDay');
    expect(entryProblem('half', 4, 0, l)).toBeNull();
    expect(entryProblem('half', 4, 0, { ...l, half: false })).toBe('noHalf');
    expect(entryProblem('absent', 0, 1, l)).toBe('notAtWork');
    expect([usualHours('present', 9), usualHours('half', 9), usualHours('medical', 9)]).toEqual([9, 4.5, 0]);
  });
  it('rounding: none, nearest, down', () => {
    const r = (how: string, minutes: string, h: number) => countedOvertime({ how, minutes }, h);
    expect([r('none', '15', 1.4), r('nearest', '30', 1.3), r('nearest', '60', 1.4), r('down', '30', 1.9), r('down', '15', 0.2), r('nearest', '15', 0.2)]).toEqual([1.4, 1.5, 1, 1.5, 0, 0.25]);
  });
  it('the deadline and the lock', () => {
    expect(sheetDeadline({ days: 1, time: '12:00' }, '2026-12-31')).toBe('2027-01-01T12:00');
    expect(nowIn('Asia/Karachi', new Date('2026-12-10T19:05:00Z'))).toBe('2026-12-11T00:05'); // past midnight there, not in London
    const at = new Date('2026-12-10T10:00:00Z'), yes = new Date('2026-12-10T11:00:00Z');
    expect(lockTime({ when: 'submit' }, at, null)).toEqual(at);
    expect(lockTime({ when: 'approval' }, at, null)).toBeNull();
    expect(lockTime({ when: 'approval' }, at, yes)).toEqual(yes);
    expect(lockTime({ when: 'hours', hours: 6 }, at, null)).toEqual(new Date('2026-12-10T16:00:00Z'));
  });
});

describe('the people on a sheet', () => {
  it('are those at the site on that date, labor and staff apart', async () => {
    const stays = await person(), moved = await person(), later = await person(A, 'labor', 0), clerk = await person(A, 'staff');
    await admin.assignment.updateMany({ where: { employeeId: moved }, data: { toDate: new Date(day(-3)) } });
    await admin.assignment.create({ data: { tenantId, employeeId: moved, siteId: B, fromDate: new Date(day(-2)) } });
    const ids = async (c: Client, date: string, category = 'labor', site = A) => (await sheet(c, date, category, site)).people.map((p) => p.id);
    expect(await ids(keeper, day(0))).toEqual([stays, later]);
    expect(await ids(keeper, day(-3))).toEqual([stays, moved]);
    expect(await ids(other, day(-2), 'labor', B)).toEqual([moved]);
    expect(await ids(keeper, day(0), 'staff')).toEqual([clerk]);
    expect((await sheet(keeper, day(-400))).closed).toBe('nobody');
  });

  it('the wage shows only to people who may see wages, for labor, while the rule says so', async () => {
    await person(); await person(A, 'staff');
    expect((await sheet(keeper)).people[0]).not.toHaveProperty('wage');
    expect((await sheet(hr)).people[0]!.wage).toBe(1500);
    expect((await sheet(hr, day(0), 'staff')).people[0]).not.toHaveProperty('wage');
    await rule('attendance.showWage', { yes: false });
    expect((await sheet(hr)).people[0]).not.toHaveProperty('wage');
  });

  it("knows each person's holiday and limits, also one person's own rule", async () => {
    const a = await person(), b = await person(), weekday = new Date(`${day(0)}T00:00:00Z`).getUTCDay();
    await rule('week.holidays', { days: [weekday] });
    await rule('week.holidays', { days: [] }, { employeeId: b });
    await rule('hours.standard', { hours: 10 }, { employeeId: b });
    const s = await sheet(keeper);
    expect(s.people.find((p) => p.id === a)).toMatchObject({ day: { kind: 'weekly' }, limits: { standard: 8, half: true, overtime: 4 } });
    expect(s.people.find((p) => p.id === b)).toMatchObject({ day: { kind: 'work' }, limits: { standard: 10 } });
    expect((await save(keeper)).body.data.people.map((p: { entry: { hours: number } }) => p.entry.hours)).toEqual([8, 10]);
  });
});

describe('entering', () => {
  it('a draft is kept, can be changed and cleared, and one person has one entry a day', async () => {
    const a = await person(), b = await person(), at = { siteId: A, date: day(0), category: 'labor' };
    let r = await keeper.put('/attendance/register', { ...at, version: 0, entries: [{ employeeId: a, statusId: S.P, overtime: 2, remarks: ' Night pour ' }] });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ state: 'draft', version: 1, closed: null });
    expect(r.body.data.people[0].entry).toEqual({ statusId: S.P, hours: 8, overtime: 2, overtimeStatus: 'none', remarks: 'Night pour' });
    expect(r.body.data.people[1].entry).toBeNull();
    r = await keeper.put('/attendance/register', { ...at, version: 1, entries: [{ employeeId: b, statusId: S.HD }] });
    expect(r.body.data.people.map((p: { entry: { hours: number } }) => p.entry.hours)).toEqual([8, 4]); // the first person kept their mark
    expect(await admin.attendanceEntry.count({ where: { tenantId } })).toBe(2);
    await expect(admin.attendanceEntry.create({ data: { tenantId, dayId: r.body.data.id, date: new Date(day(0)), employeeId: a, statusId: S.A! } })).rejects.toThrow(/Unique/);
    r = await keeper.put('/attendance/register', { ...at, version: 2, entries: [a, b].map((employeeId) => ({ employeeId, statusId: null })) });
    expect(r.body.data).toMatchObject({ state: 'new', version: 0, id: null });
    expect(await admin.attendanceDay.count({ where: { tenantId } })).toBe(0);
  });

  it('two people cannot overwrite each other', async () => {
    await person();
    expect((await save(keeper)).status).toBe(200);
    const late = await save(hr, { version: 0, mark: 'A' });
    expect(late.status).toBe(409);
    expect(message(late)).toMatch(/Someone else has changed this sheet/);
    const both = await Promise.all([save(keeper, { version: 1 }), save(hr, { version: 1 })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('refuses what the rules do not allow, with the name', async () => {
    const a = await person(A, 'labor', -60, 'Bashir'), clerk = await person(A, 'staff', -60, 'Nadia');
    const tryOne = async (change: object) => message(await save(keeper, { change: { [a]: change } }));
    expect(await tryOne({ hours: 9 })).toBe('Bashir: a full day is 8 hours. Enter more than that as overtime.');
    expect(await tryOne({ overtime: 5 })).toBe('Bashir: at most 4 hours of overtime can be entered for one day.');
    expect(await tryOne({ statusId: S.A, overtime: 1 })).toMatch(/not at work/);
    expect(message(await save(keeper, { category: 'staff', change: { [clerk]: { overtime: 1 } } }))).toBe('Nadia: overtime is not paid, so it cannot be entered.');
    await rule('attendance.halfDay', { allowed: false });
    expect(await tryOne({ statusId: S.HD })).toMatch(/half day is not allowed/);
    await rule('overtime.most', { limited: false });
    expect((await save(keeper, { change: { [a]: { overtime: 16 } } })).status).toBe(200);
    await admin.attendanceStatus.update({ where: { id: S.UL }, data: { isActive: false } });
    try { expect(await tryOne({ statusId: S.UL })).toMatch(/pick a status/); } finally { await admin.attendanceStatus.update({ where: { id: S.UL }, data: { isActive: true } }); }
    expect((await save(keeper, { change: { [a]: { overtime: 1.234 } } })).status).toBe(400);
  });

  it('not for tomorrow, not for a switched-off site, not for somebody from elsewhere', async () => {
    await person();
    const away = await person(B);
    expect(message(await save(keeper, { date: day(1) }))).toMatch(/today and earlier/);
    const r = await keeper.put('/attendance/register', { siteId: A, date: day(0), category: 'labor', version: 0, entries: [{ employeeId: away, statusId: S.P }] });
    expect(message(r)).toBe('Someone on this sheet did not work at this site on that date. Reload the page.');
    await admin.site.update({ where: { id: A }, data: { isActive: false } });
    try {
      expect(message(await save(hr))).toMatch(/switched off/);
      expect((await sheet(hr)).closed).toBe('siteOff');
    } finally { await admin.site.update({ where: { id: A }, data: { isActive: true } }); }
  });

  it('rights: each site its own, looking is not entering, another company sees nothing', async () => {
    await person();
    expect((await other.get(url(day(0)))).status).toBe(404);
    expect((await stranger.get(url(day(0)))).status).toBe(404);
    expect((await other.put('/attendance/register', { siteId: A, date: day(0), category: 'labor', version: 0, entries: [] })).status).toBe(404);
    expect((await sheet(boss)).closed).toBe('view');
    expect((await save(boss)).status).toBe(403);
    expect((await keeper.get('/attendance/sites')).body.data.sites).toMatchObject([{ id: A, code: 'S01', name: 'Canal Road', project: { name: 'Housing' }, mayEnter: true }]);
    expect((await boss.get('/attendance/sites')).body.data.sites.map((s: { mayEnter: boolean }) => s.mayEnter)).toEqual([false, false]);
  });
});

describe('submitting and locking', () => {
  it('needs everybody marked; then the timekeeper cannot change it (acceptance test 2)', async () => {
    const a = await person(); await person();
    const part = await keeper.put('/attendance/register', { siteId: A, date: day(0), category: 'labor', version: 0, submit: true, entries: [{ employeeId: a, statusId: S.P }] });
    expect(message(part)).toBe('1 person is not marked yet.');
    expect(await admin.attendanceDay.count({ where: { tenantId } })).toBe(0);
    const r = await save(keeper, { submit: true, change: { [a]: { overtime: 2 } } });
    expect(r.body.data).toMatchObject({ state: 'frozen', closed: 'frozen', late: false, approval: 'none', submittedBy: 'Test t_att_keeper', mayReopen: false });
    expect(r.body.data.people[0].entry.overtimeStatus).toBe('pending');
    for (const c of [keeper, hr]) expect(message(await save(c, { mark: 'A' }))).toMatch(/locked/);
    const log = await admin.auditLog.findFirstOrThrow({ where: { tenantId, entity: 'attendance', action: 'submit' } });
    expect(log).toMatchObject({ siteId: A, after: { site: 'Canal Road', date: day(0), late: false } });
    expect((log.after as { marks: string[] }).marks[0]).toMatch(/Worker \d+, P, 8 h, overtime 2 h/);
  });

  it('locked after some hours: open until then, and it must stay complete', async () => {
    await rule('attendance.lock', { when: 'hours', hours: 2 });
    const a = await person();
    const r = await save(keeper, { submit: true });
    expect(r.body.data).toMatchObject({ state: 'submitted', closed: null });
    expect(new Date(r.body.data.lockedAt).getTime() - new Date(r.body.data.submittedAt).getTime()).toBe(2 * 3_600_000);
    expect(message(await save(keeper, { change: { [a]: { statusId: null } } }))).toBe('1 person is not marked yet.');
    expect((await save(keeper, { mark: 'A' })).body.data).toMatchObject({ state: 'submitted', lockedAt: r.body.data.lockedAt });
    const log = await admin.auditLog.findFirstOrThrow({ where: { tenantId, entity: 'attendance', action: 'update' } });
    expect([(log.before as { marks: string[] }).marks[0], (log.after as { marks: string[] }).marks[0]]).toEqual([expect.stringContaining(', P, 8 h'), expect.stringMatching(/, A$/)]);
    await admin.attendanceDay.updateMany({ where: { tenantId }, data: { lockedAt: new Date(Date.now() - 1000) } });
    expect((await sheet(keeper)).state).toBe('frozen');
    expect((await save(keeper)).status).toBe(400);
  });

  it('locked when HR approves it; what HR enters needs no second step, unless the rule wants another person', async () => {
    await rule('attendance.lock', { when: 'approval' });
    await person();
    let s = (await save(keeper, { submit: true })).body.data as Sheet;
    expect(s).toMatchObject({ state: 'submitted', approval: 'waiting', closed: null, mayApprove: false, lockedAt: null });
    const seen = s.version;
    s = (await save(keeper, { mark: 'A' })).body.data;
    expect(s.approval).toBe('waiting');
    expect((await keeper.post(`/attendance/register/${s.id}/approve`, { version: s.version })).status).toBe(403);
    expect((await officer.post(`/attendance/register/${s.id}/approve`, { version: seen })).status).toBe(409); // changed since they looked
    const yes = await officer.post(`/attendance/register/${s.id}/approve`, { version: s.version });
    expect(yes.body.data).toMatchObject({ state: 'frozen', approval: 'approved', approvedBy: 'Test t_att_officer', mayReopen: true });
    expect((await officer.post(`/attendance/register/${s.id}/approve`, { version: s.version + 1 })).status).toBe(400);

    expect((await save(hr, { date: day(-1), submit: true })).body.data).toMatchObject({ state: 'frozen', approval: 'approved' });
    await rule('own.sheets', { yes: false });
    s = (await save(hr, { date: day(-2), submit: true })).body.data;
    expect(s).toMatchObject({ approval: 'waiting', mayApprove: true, needsOther: true });
    expect(message(await hr.post(`/attendance/register/${s.id}/approve`, { version: s.version }))).toMatch(/Someone else/);
    expect((await officer.post(`/attendance/register/${s.id}/approve`, { version: s.version })).status).toBe(200);
  });

  it('after the deadline: accepted and marked late, or HR accepts it, or only HR enters it', async () => {
    const a = await person();
    expect((await save(keeper, { date: day(-9), submit: true })).body.data).toMatchObject({ state: 'frozen', late: true, approval: 'none' });
    await rule('attendance.late', { how: 'hr' }, { siteId: A });
    const s = (await save(keeper, { date: day(-8), submit: true })).body.data as Sheet;
    expect(s).toMatchObject({ state: 'submitted', late: true, approval: 'waiting' });
    expect((await hr.post(`/attendance/register/${s.id}/approve`, { version: s.version })).body.data.state).toBe('frozen');
    await admin.rule.deleteMany({ where: { tenantId } });
    await rule('attendance.late', { how: 'refused' });
    expect((await sheet(keeper, day(-7))).closed).toBe('late');
    expect(message(await save(keeper, { date: day(-7), submit: true }))).toMatch(/Ask HR/);
    expect((await save(hr, { date: day(-7), submit: true })).body.data).toMatchObject({ state: 'frozen', late: true });
    // A longer time to submit is another rule, also for one category only.
    await rule('attendance.deadline', { days: 10, time: '12:00' }, { category: 'labor' });
    expect((await save(keeper, { date: day(-6), submit: true, change: { [a]: { statusId: S.A } } })).body.data).toMatchObject({ late: false, state: 'frozen' });
  });

  it('HR opens a sheet again with a reason: the timekeeper changes it, the log keeps both', async () => {
    await rule('attendance.late', { how: 'refused' });
    await rule('attendance.deadline', { days: 9, time: '12:00' });
    const a = await person(), s = (await save(keeper, { date: day(-5), submit: true, change: { [a]: { overtime: 1 } } })).body.data as Sheet;
    expect((await keeper.post(`/attendance/register/${s.id}/reopen`, { reason: 'x' })).status).toBe(403);
    expect((await hr.post(`/attendance/register/${s.id}/reopen`, {})).status).toBe(400);
    expect((await stranger.post(`/attendance/register/${s.id}/reopen`, { reason: 'x' })).status).toBe(404);
    await admin.rule.deleteMany({ where: { tenantId, key: 'attendance.deadline' } }); // now long past the time
    expect((await hr.post(`/attendance/register/${s.id}/reopen`, { reason: 'Wrong man marked' })).body.data).toMatchObject({ state: 'draft', submittedBy: null, reopened: true });
    expect((await sheet(keeper, day(-5))).closed).toBeNull();
    expect((await save(keeper, { date: day(-5), submit: true, mark: 'A' })).body.data).toMatchObject({ state: 'frozen', late: false });
    const log = await admin.auditLog.findMany({ where: { tenantId, entity: 'attendance' }, orderBy: { createdAt: 'asc' } });
    expect(log.map((l) => l.action)).toEqual(['submit', 'reopen', 'submit']);
    expect(log[1]).toMatchObject({ before: { marks: [expect.stringContaining('overtime 1 h')] }, after: { reason: 'Wrong man marked' } });
  });

  it('overtime needs HR, or counts at once where the rule says so; a decision stands only for the same hours', async () => {
    const a = await person(), status = async () => (await admin.attendanceEntry.findFirstOrThrow({ where: { employeeId: a } })).overtimeStatus;
    const s = (await save(keeper, { submit: true, change: { [a]: { overtime: 2 } } })).body.data as Sheet;
    const reopen = () => hr.post(`/attendance/register/${s.id}/reopen`, { reason: 'x' });
    await admin.attendanceEntry.updateMany({ where: { employeeId: a }, data: { overtimeStatus: 'approved' } });
    await reopen();
    await save(keeper, { submit: true, change: { [a]: { overtime: 2, remarks: 'Same hours' } } });
    expect(await status()).toBe('approved');
    await reopen();
    await save(keeper, { submit: true, change: { [a]: { overtime: 3 } } });
    expect(await status()).toBe('pending');
    await reopen();
    await rule('overtime.approval', { yes: false });
    await save(keeper, { submit: true, change: { [a]: { overtime: 1 } } });
    expect(await status()).toBe('approved');
  });
});

describe('what is entered holds', () => {
  it('transfers, last days and joining dates may not cut it off', async () => {
    const a = await person(A, 'labor', -60, 'Bashir');
    await save(keeper, { date: day(-1), submit: true });
    const move = (startDate: string) => hr.post('/transfers', { employeeIds: [a], toSiteId: B, startDate, reason: 'x', approve: true });
    const no = await move(day(-1));
    expect(no.status).toBe(409);
    expect(message(no)).toMatch(/attendance of Bashir is already entered for/);
    const ok = await move(day(0));
    expect(ok.status).toBe(201);
    await save(other, { siteId: B, submit: true });
    expect((await hr.post(`/transfers/${ok.body.data[0].id}/cancel`)).status).toBe(409);
    expect((await hr.post(`/employees/${a}/leave`, { lastDay: day(0) })).status).toBe(200);

    const b = await person(A, 'labor', -60, 'Nasir');
    await save(keeper, { date: day(-3) });
    expect((await hr.post(`/employees/${b}/leave`, { lastDay: day(-4) })).status).toBe(409);
    expect((await hr.put(`/employees/${b}`, { name: 'Nasir', cnic: '3520288888881', designationId: mason, joiningDate: day(-2) })).status).toBe(409);
    expect((await hr.put(`/employees/${b}`, { name: 'Nasir', cnic: '3520288888881', designationId: mason, joiningDate: day(-3) })).status).toBe(200);
    expect((await admin.assignment.findFirstOrThrow({ where: { employeeId: b } })).toDate).toBeNull();
  });

  it('a person or a status on the register cannot be deleted', async () => {
    const a = await person();
    expect((await hr.get(`/employees/${a}`)).body.data.mayDelete).toBe(true);
    await save(keeper);
    expect((await hr.get(`/employees/${a}`)).body.data.mayDelete).toBe(false);
    expect(message(await hr.del(`/employees/${a}`))).toMatch(/attendance is entered/);
    const used = await owner.del(`/attendance-statuses/${S.P}`);
    expect(used.status).toBe(409);
    expect(message(used)).toMatch(/used on the attendance register/);
  });

  it('comes back from a backup exactly as it was', async () => {
    await person(); await person();
    await save(keeper, { submit: true });
    const all = async () => [await admin.attendanceDay.findMany({ where: { tenantId } }), await admin.attendanceEntry.findMany({ where: { tenantId }, orderBy: { employeeId: 'asc' } })];
    const before = await all(), ctx = { tenantId, userId: ownerId };
    const file = JSON.parse(JSON.stringify(await withContext(ctx, (tx) => exportCompany(tx, tenantId, 'manual'))));
    await admin.attendanceDay.deleteMany({ where: { tenantId } });
    await withContext(ctx, (tx) => restoreCompany(tx, ctx, tenantId, file), { timeout: 60_000 });
    expect(await all()).toEqual(before);
  });
});
