import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, formatDate, MODULE_KEYS, notificationText, rolePermissions, todayIn, type NotificationRow } from '@wfp/shared';
import { createApp } from '../src/app';
import { withContext } from '../src/db/prisma';
import { sweepCompany } from '../src/modules/notifications/notifications.service';
import { provisionCompany } from '../src/services/company-setup';
import { addChannel, MAX_TRIES, type Outgoing } from '../src/services/notify';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// Notifications: who hears what about attendance, the company's rules on it, switching kinds off, and other channels.
const app = createApp();
const PW = 'Nt#12345';
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);
const date = (s: string) => new Date(`${s}T00:00:00Z`);
type Call = (method: 'get' | 'post' | 'put', path: string, body?: object) => Promise<request.Response>;
let tenantId = '', A = '', B = '', mason = '', n = 0;
const U: Record<string, string> = {};
const S: Record<string, string> = {};
let keeper: Call, hr: Call, hrB: Call, helper: Call, stranger: Call, boss: Call;

async function person(siteId = A) {
  n += 1;
  return (await admin.employee.create({ data: { tenantId, number: `N-${String(n).padStart(3, '0')}`, category: 'labor', name: `Worker ${n}`, designationId: mason, joiningDate: date('2025-01-01'), assignments: { create: [{ siteId, fromDate: date('2025-01-01') }] } } })).id;
}
/** A locked sheet as it lies in the database. */
async function sheet(on: string, people: string[], siteId = A) {
  const at = new Date(Date.now() - 60_000);
  const d = await admin.attendanceDay.create({ data: { tenantId, siteId, date: date(on), category: 'labor', status: 'submitted', submittedBy: 'Keeper One', submittedById: U.keeper!, submittedAt: at, lockedAt: at } });
  for (const employeeId of people) await admin.attendanceEntry.create({ data: { tenantId, dayId: d.id, date: d.date, employeeId, statusId: S.P!, hours: 8 } });
  return d.id;
}
const rule = (key: string, value: object) => admin.rule.create({ data: { tenantId, key, value, before: {}, fromDate: date('2020-01-01'), status: 'active', reason: 'x', createdBy: 'Test', createdById: tenantId } });
/** Every day is overdue from its own midnight: the results do not depend on the time the test runs. */
const dueAtOnce = () => rule('attendance.deadline', { days: 0, time: '00:00' });
const setting = (key: string, value: unknown) => admin.companySetting.upsert({ where: { tenantId_key: { tenantId, key } }, create: { tenantId, key, value: value as object }, update: { value: value as object } });
const sweep = () => withContext({ userId: '00000000-0000-0000-0000-000000000000', tenantId }, (tx) => sweepCompany(tx, tenantId));
const mine = async (c: Call, q = '') => (await c('get', `/notifications${q}`)).body.data as { unread: number; total: number; rows: NotificationRow[] };
const kinds = async (c: Call) => (await mine(c)).rows.map((r) => r.kind);
const submit = (c: Call, on: string, people: string[], siteId = A) =>
  c('put', '/attendance/register', { siteId, date: on, category: 'labor', version: 0, submit: true, entries: people.map((employeeId) => ({ employeeId, statusId: S.P })) });

beforeAll(async () => {
  const co = await makeCompany('T_NTF', MODULE_KEYS), foreign = await makeCompany('T_NTF2', MODULE_KEYS);
  tenantId = co.company.id;
  for (const c of [co, foreign]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  await admin.site.update({ where: { id: co.site.id }, data: { isActive: false } });
  mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  const user = async (id: string, role: string, sites: string[], tenant = tenantId) => {
    const u = await makeUser(`t_ntf_${id.toLowerCase()}`, PW, 'user', tenant);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId: tenant, userId: u.id, siteId, permissions: rolePermissions(role, MODULE_KEYS) } });
    U[id] = u.id;
  };
  await user('keeper', 'timekeeper', [A]); await user('helper', 'timekeeper', [A]); await user('hr', 'hr-manager', [A, B]); await user('hrB', 'hr-manager', [B]);
  await user('stranger', 'hr-manager', [foreign.site.id], foreign.company.id);
  await makeUser('t_ntf_boss', PW, 'company_owner', tenantId);
  // Only Keeper One is named on the site: the helper may enter, but is not told about overdue days.
  await admin.sitePerson.create({ data: { tenantId, siteId: A, role: 'timekeeper', userId: U.keeper, name: 'Keeper One', fromDate: date('2025-01-01') } });
  [keeper, hr, hrB, helper, stranger, boss] = (await Promise.all(['keeper', 'hr', 'hrB', 'helper', 'stranger', 'boss'].map((u) => signIn(app, `t_ntf_${u.toLowerCase()}`, PW))))
    .map((auth) => ((m, p, b) => request(app)[m](`/api/v1${p}`).set('Authorization', auth).send(b)) as Call) as [Call, Call, Call, Call, Call, Call];
});
beforeEach(async () => {
  n = 0;
  await admin.notification.deleteMany({ where: { tenantId } });
  await admin.attendanceCorrection.deleteMany({ where: { tenantId } });
  await admin.attendanceDay.deleteMany({ where: { tenantId } });
  await admin.employee.deleteMany({ where: { tenantId } });
  await admin.rule.deleteMany({ where: { tenantId } });
  await admin.companySetting.deleteMany({ where: { tenantId, key: { startsWith: 'notify' } } });
  await admin.user.updateMany({ where: { tenantId }, data: { notificationsOff: [] } });
  await rule('week.holidays', { days: [] }); // so a test does not depend on the weekday it runs on
});
afterAll(async () => { await dropCompany('T_NTF'); await dropCompany('T_NTF2'); await admin.$disconnect(); });

describe('overdue sheets', () => {
  it('the named timekeeper and HR hear once per day; days older than a week and before the first sheet are left out', async () => {
    const a = await person();
    await dueAtOnce();
    await sheet(day(-12), [a]); // counting starts here
    expect((await sweep()).made).toBe(3 * 7); // the timekeeper, HR, and the Super Administrator, who may approve everywhere
    const k = await mine(keeper);
    expect(k.rows.map((r) => r.data.date)).toEqual([0, -1, -2, -3, -4, -5, -6].map(day));
    expect(k.rows.every((r) => r.kind === 'attendance.overdue' && r.data.site === 'Canal Road' && r.link?.startsWith(`/attendance/daily?site=${A}`))).toBe(true);
    expect((await mine(hr)).total).toBe(k.total);
    expect((await mine(helper)).total).toBe(0);
    expect((await mine(hrB)).total).toBe(0);
    expect((await sweep()).made).toBe(0); // once only
  });

  it('follows the company rule, and a submitted day is marked read for everybody', async () => {
    const a = await person();
    await dueAtOnce();
    await sheet(day(-1), [a]);
    await setting('notifyOverdue', 'keeper');
    await sweep();
    expect([(await mine(keeper)).total, (await mine(hr)).total]).toEqual([1, 0]);
    await setting('notifyOverdue', 'hr');
    await sweep();
    expect([(await mine(keeper)).total, (await mine(hr)).total]).toEqual([1, 1]);
    expect((await submit(keeper, day(0), [a])).status).toBe(200);
    const overdue = async (c: Call) => (await mine(c, '?unread=1')).rows.filter((r) => r.kind === 'attendance.overdue').length;
    expect([await overdue(keeper), await overdue(hr)]).toEqual([0, 0]);
    await admin.notification.deleteMany({ where: { tenantId } });
    await setting('notifyOverdue', 'none');
    expect((await sweep()).made).toBe(0);
  });

  it('nobody named: whoever may enter there and does not approve', async () => {
    await admin.sitePerson.updateMany({ where: { tenantId, siteId: A }, data: { userId: null } });
    try {
      const a = await person();
      await dueAtOnce();
      await sheet(day(-1), [a]);
      await sweep();
      expect([(await mine(keeper)).total, (await mine(helper)).total, (await mine(hr)).total]).toEqual([1, 1, 1]);
    } finally {
      await admin.sitePerson.updateMany({ where: { tenantId, siteId: A }, data: { userId: U.keeper } });
    }
  });
});

describe('sheets, corrections and who hears', () => {
  it('a sheet in time is no news; a late one is, and so is every one when the company wants it', async () => {
    const a = await person();
    await sheet(day(-9), [a]);
    expect((await submit(keeper, day(0), [a])).status).toBe(200);
    expect((await mine(hr)).total).toBe(0);
    expect((await submit(keeper, day(-3), [a])).status).toBe(200);
    const late = (await mine(hr)).rows;
    expect(late.map((r) => [r.kind, r.data.late, r.data.waiting, r.data.by])).toEqual([['attendance.submitted', true, false, 'Test t_ntf_keeper']]);
    expect((await mine(keeper)).total).toBe(0); // who did it is not told
    await setting('notifySubmitted', 'all');
    expect((await submit(keeper, day(-1), [a])).status).toBe(200);
    expect((await mine(hr)).total).toBe(2);
    await setting('notifySubmitted', 'none');
    expect((await submit(keeper, day(-4), [a])).status).toBe(200);
    expect((await mine(hr)).total).toBe(2);
  });

  it('a late sheet that HR must accept: HR is asked, the timekeeper hears it was accepted; opening a day again tells the timekeepers', async () => {
    const a = await person();
    await sheet(day(-9), [a]);
    await rule('attendance.late', { how: 'hr' });
    const sent = (await submit(keeper, day(-3), [a])).body.data;
    expect((await mine(hr)).rows[0]).toMatchObject({ kind: 'attendance.submitted', data: { waiting: true, late: true } });
    expect((await hr('post', `/attendance/register/${sent.id}/approve`, { version: sent.version })).status).toBe(200);
    expect((await mine(keeper)).rows.map((r) => [r.kind, r.data.by])).toEqual([['attendance.accepted', 'Test t_ntf_hr']]);
    expect((await hr('post', `/attendance/register/${sent.id}/reopen`, { reason: 'Two people missing' })).status).toBe(200);
    expect((await mine(keeper)).rows[0]).toMatchObject({ kind: 'attendance.reopened', data: { reason: 'Two people missing' } });
    expect((await mine(helper)).total).toBe(0); // a keeper is named: only they, and who submitted it
  });

  it('a correction asked tells HR at that site; the decision tells whoever asked', async () => {
    const a = await person(), b = await person(B);
    await sheet(day(-5), [a]); await sheet(day(-5), [b], B);
    const ask = await keeper('post', '/attendance/corrections', { siteId: A, date: day(-5), category: 'labor', employeeId: a, statusId: S.A, reason: 'Was absent' });
    expect(ask.status).toBe(201);
    const asked = (await mine(hr)).rows;
    expect(asked.map((r) => [r.kind, r.data.employee, r.link])).toEqual([['correction.asked', 'Worker 1', '/attendance/corrections?status=pending&q=N-001']]);
    expect((await mine(hrB)).total).toBe(0);
    expect((await hr('post', '/attendance/corrections/decide', { ids: [ask.body.data.id], approve: false, note: 'Was there' })).status).toBe(200);
    expect((await mine(keeper)).rows.map((r) => [r.kind, r.data.approved, r.data.note])).toEqual([['correction.decided', false, 'Was there']]);
    // HR correcting at once tells nobody.
    expect((await hr('post', '/attendance/corrections', { siteId: B, date: day(-5), category: 'labor', employeeId: b, statusId: S.A, reason: 'x' })).status).toBe(201);
    expect([(await mine(hrB)).total, (await mine(hr)).total]).toEqual([0, 1]);
  });
});

describe('a person\'s own notifications', () => {
  it('only their own, read one or all, and hidden when the site is no longer theirs', async () => {
    const a = await person();
    await dueAtOnce();
    await sheet(day(-1), [a]);
    await sweep();
    const [first] = (await mine(keeper)).rows;
    expect((await hr('post', '/notifications/read', { ids: [first!.id] })).body.data.unread).toBe(1); // not theirs: nothing happens
    expect((await mine(keeper)).unread).toBe(1);
    expect((await keeper('post', '/notifications/read', { ids: [first!.id] })).body.data.unread).toBe(0);
    expect((await mine(keeper, '?unread=1')).total).toBe(0);
    expect((await keeper('post', '/notifications/read', { all: true, read: false })).body.data.unread).toBe(1);
    expect((await mine(stranger)).total).toBe(0);
    const access = await admin.userSite.findFirstOrThrow({ where: { userId: U.keeper, siteId: A } });
    await admin.userSite.delete({ where: { id: access.id } });
    try {
      expect((await mine(keeper)).total).toBe(0);
      expect((await keeper('post', '/notifications/read', { all: true })).body.data.unread).toBe(0);
    } finally {
      await admin.userSite.create({ data: { tenantId, userId: U.keeper!, siteId: A, permissions: access.permissions } });
    }
    expect((await mine(keeper)).unread).toBe(1); // back again, as it was
  });

  it('each person switches off kinds they do not want; kinds they cannot get are not offered', async () => {
    const prefs = async (c: Call) => (await c('get', '/notifications/preferences')).body.data as { key: string; on: boolean }[];
    expect((await prefs(keeper)).map((k) => k.key)).toEqual(['attendance.overdue', 'attendance.accepted', 'attendance.reopened', 'correction.decided', 'medical.decided']);
    expect((await prefs(hr)).map((k) => k.key)).toEqual(['attendance.overdue', 'attendance.submitted', 'attendance.accepted', 'attendance.reopened', 'correction.asked', 'correction.decided', 'medical.reported', 'medical.decided', 'leave.shortened', 'payroll.pending', 'payroll.decided', 'payroll.finalized']);
    const off = await keeper('put', '/notifications/preferences', { off: ['attendance.overdue', 'correction.asked'] });
    expect(off.body.data.find((k: { key: string }) => k.key === 'attendance.overdue').on).toBe(false);
    expect((await admin.user.findUniqueOrThrow({ where: { id: U.keeper } })).notificationsOff).toEqual(['attendance.overdue']);
    expect((await keeper('put', '/notifications/preferences', { off: ['nonsense'] })).status).toBe(400);
    const a = await person();
    await dueAtOnce();
    await sheet(day(-1), [a]);
    await sweep();
    expect([(await mine(keeper)).total, (await mine(hr)).total]).toEqual([0, 1]);
  });

  it('a company that does not let people opt out: choices are refused and earlier ones are not used', async () => {
    await keeper('put', '/notifications/preferences', { off: ['attendance.overdue'] });
    await setting('notifyOptOut', 'no');
    const refused = await keeper('put', '/notifications/preferences', { off: [] });
    expect([refused.status, refused.body.error.code]).toEqual([409, 'not_allowed']);
    const a = await person();
    await dueAtOnce();
    await sheet(day(-1), [a]);
    await sweep();
    expect([(await mine(keeper)).total, (await mine(hr)).total]).toEqual([1, 1]); // the keeper's earlier "off" does not count
  });

  it('the platform owner and people of no company have no bell', async () => {
    const owner = await signIn(app, 'platform', process.env.PLATFORM_TEST_PASSWORD ?? '').catch(() => null);
    if (owner) expect((await request(app).get('/api/v1/notifications').set('Authorization', owner)).status).toBe(403);
    expect((await request(app).get('/api/v1/notifications')).status).toBe(401);
  });
});

describe('keeping and sending', () => {
  it('removes old ones after the days the company keeps them', async () => {
    const old = new Date(Date.now() - 40 * 86_400_000);
    await admin.notification.create({ data: { tenantId, userId: U.keeper!, kind: 'correction.decided', data: {}, createdAt: old } });
    expect((await sweep()).removed).toBe(0);
    await setting('notifyKeepDays', 30);
    expect((await sweep()).removed).toBe(1);
  });

  it('another channel gets a delivery for what it wants, and tries again until it gives up', async () => {
    const out: Outgoing[] = [];
    let fail = false;
    const remove = addChannel({ key: 'test-sms', wants: (m, kind) => m.id === U.keeper && kind === 'attendance.overdue', send: async (o) => { if (fail) throw new Error('No signal'); out.push(o); } });
    try {
      const a = await person();
      await dueAtOnce();
      await sheet(day(-1), [a]);
      const first = await sweep();
      expect(first.sent).toBe(1);
      expect(out[0]).toMatchObject({ userId: U.keeper, kind: 'attendance.overdue', title: 'Attendance sheet overdue', link: expect.stringContaining('/attendance/daily') });
      expect(out[0]!.body).toContain(`Canal Road, labor, ${formatDate(day(0), 'DD/MM/YYYY')}: not submitted yet.`);
      expect(await admin.notificationDelivery.count({ where: { tenantId, status: 'sent' } })).toBe(1);
      fail = true;
      await admin.notification.deleteMany({ where: { tenantId } });
      await sweep();
      for (let i = 1; i < MAX_TRIES; i += 1) await sweep();
      const d = await admin.notificationDelivery.findFirstOrThrow({ where: { tenantId } });
      expect([d.status, d.attempts, d.error]).toEqual(['failed', MAX_TRIES, 'No signal']);
    } finally { remove(); }
  });
});

describe('the words', () => {
  const fmt = (iso: string) => formatDate(iso, 'DD/MM/YYYY');
  it('in English and Urdu', () => {
    const d = { site: 'Canal Road', date: '2026-12-20', category: 'labor' as const, by: 'Asma', deadline: '2026-12-21 12:00', reason: 'Two missing', employee: 'Aslam Khan', approved: true, note: 'OK' };
    expect(notificationText('attendance.overdue', d, 'en', fmt)).toEqual({ title: 'Attendance sheet overdue', body: 'Canal Road, labor, 20/12/2026: not submitted yet. It was due 21/12/2026 12:00.' });
    expect(notificationText('attendance.overdue', d, 'ur', fmt).body).toBe('Canal Road، مزدور، 20/12/2026: ابھی جمع نہیں ہوئی۔ آخری وقت 21/12/2026 12:00 تھا۔');
    expect(notificationText('attendance.reopened', d, 'en', fmt).body).toBe('Canal Road, labor, 20/12/2026: opened again by Asma. Reason: Two missing. Change it and submit it again.');
    expect(notificationText('correction.decided', { ...d, approved: false }, 'en', fmt)).toEqual({ title: 'Correction refused', body: 'Aslam Khan, Canal Road, labor, 20/12/2026: refused by Asma. Note: OK.' });
    expect(notificationText('attendance.submitted', { ...d, waiting: true, late: true }, 'en', fmt)).toEqual({ title: 'Attendance sheet waits for you', body: 'Canal Road, labor, 20/12/2026: submitted by Asma, after the deadline. Approve it, or open it again.' });
  });
});

// Last: a restore signs everybody out.
describe('backups', () => {
  it('leave notifications out; a restore empties them and keeps what each person switched off', async () => {
    await admin.user.update({ where: { id: U.keeper }, data: { notificationsOff: ['attendance.reopened'] } });
    await admin.notification.create({ data: { tenantId, userId: U.keeper!, kind: 'correction.decided', data: {} } });
    const made = await boss('post', '/backups');
    expect(made.status).toBe(201);
    await admin.user.update({ where: { id: U.keeper }, data: { notificationsOff: [] } });
    expect((await boss('post', `/backups/${made.body.data.name}/restore?wait=true`)).status).toBe(200);
    expect(await admin.notification.count({ where: { tenantId } })).toBe(0);
    expect((await admin.user.findUniqueOrThrow({ where: { id: U.keeper } })).notificationsOff).toEqual(['attendance.reopened']);
  });
});
