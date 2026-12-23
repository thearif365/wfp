import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, MODULE_KEYS, rolePermissions, todayIn, type LineValues, type OfflinePack, type PhoneSend, type SendResult, type Sheet } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { withContext } from '../src/db/prisma';
import { exportCompany, restoreCompany } from '../src/modules/backups/backups.service';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// Attendance without internet: what the phone keeps, and what happens to the marks it sends later.

const app = createApp();
const PW = 'At#12345';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
  put: (p: string, b: object) => request(app).put(`/api/v1${p}`).set('Authorization', auth).send(b),
});
type Client = ReturnType<typeof call>;
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);

let tenantId = '', A = '', B = '', mason = '', ownerId = '';
let keeper: Client, other: Client, hr: Client, boss: Client, stranger: Client;
const S: Record<string, string> = {};
let n = 0;

async function person(siteId = A, category = 'labor') {
  n += 1;
  return (await admin.employee.create({ data: {
    tenantId, number: `O-${String(n).padStart(3, '0')}`, category, name: `Worker ${n}`, designationId: mason, joiningDate: new Date(day(-60)),
    assignments: { create: [{ siteId, fromDate: new Date(day(-60)) }] }, pay: { create: [{ fromDate: new Date(day(-60)), amount: 1500, setBy: 'Test' }] },
  } })).id;
}
const setting = (key: string, value: unknown) => admin.companySetting.upsert({ where: { tenantId_key: { tenantId, key } }, create: { tenantId, key, value: value as object }, update: { value: value as object } });
const rule = (key: string, value: object) => admin.rule.create({ data: { tenantId, key, value, before: {}, fromDate: new Date('2020-01-01'), status: 'active', reason: 'x', createdBy: 'Test', createdById: tenantId } });
const sheet = async (c: Client, date = day(0), siteId = A) => (await c.get(`/attendance/register?siteId=${siteId}&date=${date}&category=labor`)).body.data as Sheet;
const line = (code: string, more: Partial<LineValues> = {}): LineValues => ({ statusId: S[code]!, hours: code === 'P' ? 8 : 0, overtime: 0, remarks: null, ...more });
/** What the phone sends: each line with what it had for it. */
const send = (c: Client, entries: { id: string; code: string | null; was?: LineValues | null; overtime?: number }[], o: { date?: string; submit?: boolean; id?: string; siteId?: string } = {}) =>
  c.post('/attendance/offline', {
    id: o.id ?? randomUUID(), siteId: o.siteId ?? A, date: o.date ?? day(0), category: 'labor', madeAt: new Date().toISOString(), submit: o.submit ?? false,
    entries: entries.map((e) => ({ employeeId: e.id, statusId: e.code && S[e.code], ...(e.overtime ? { overtime: e.overtime } : {}), was: e.was ?? null })),
  } satisfies PhoneSend);
const result = (r: request.Response) => r.body.data?.result as SendResult;
const marked = async (id: string, date = day(0)) => (await admin.attendanceEntry.findFirst({ where: { tenantId, employeeId: id, date: new Date(date) }, include: { status: true } }))?.status.code ?? null;
/** HR saves one person's line on the register. */
const hrMarks = async (id: string, code: string, date = day(0)) => {
  const s = await sheet(hr, date);
  return hr.put('/attendance/register', { siteId: A, date, category: 'labor', version: s.version, entries: [{ employeeId: id, statusId: S[code] }] });
};

beforeAll(async () => {
  const co = await makeCompany('T_OFF', MODULE_KEYS), foreign = await makeCompany('T_OFF2', MODULE_KEYS);
  tenantId = co.company.id;
  for (const c of [co, foreign]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  const user = async (id: string, role: string, sites: string[], tenant = tenantId) => {
    const u = await makeUser(`t_off_${id}`, PW, 'user', tenant);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId: tenant, userId: u.id, siteId, permissions: rolePermissions(role, MODULE_KEYS) } });
  };
  await user('keeper', 'timekeeper', [A]);
  await user('other', 'timekeeper', [B]);
  await user('hr', 'hr-manager', [A, B]);
  await user('boss', 'management', [A, B]);
  await user('stranger', 'hr-manager', [foreign.site.id], foreign.company.id);
  ownerId = (await makeUser('t_off_owner', PW, 'company_owner', tenantId)).id;
  const all = await Promise.all(['keeper', 'other', 'hr', 'boss', 'stranger'].map((u) => signIn(app, `t_off_${u}`, PW)));
  [keeper, other, hr, boss, stranger] = all.map(call) as [Client, Client, Client, Client, Client];
});
beforeEach(async () => {
  await admin.offlineSend.deleteMany({ where: { tenantId } });
  await admin.attendanceCorrection.deleteMany({ where: { tenantId } });
  await admin.attendanceDay.deleteMany({ where: { tenantId } });
  await admin.employee.deleteMany({ where: { tenantId } });
  await admin.rule.deleteMany({ where: { tenantId } });
  await admin.companySetting.deleteMany({ where: { tenantId, key: { startsWith: 'offline' } } });
  n = 0;
});
afterAll(async () => { await dropCompany('T_OFF'); await dropCompany('T_OFF2'); await admin.$disconnect(); });

describe('what the phone keeps', () => {
  const pack = async (c: Client) => (await c.get('/attendance/offline')).body.data as OfflinePack;
  it('the open days of the sites where the person enters attendance, without wages', async () => {
    await rule('attendance.showWage', { yes: true });
    await person(); await person(B);
    await rule('attendance.deadline', { days: 1, time: '23:59' }); // today and yesterday are open
    const p = await pack(keeper);
    expect(p.sites.map((s) => s.id)).toEqual([A]);
    expect(p.afterSignIn).toBe(true);
    expect(p.sheets.map((s) => `${s.date} ${s.category}`)).toEqual([`${day(0)} labor`, `${day(-1)} labor`]);
    expect(p.sheets.every((s) => s.site.id === A && !s.showWage && s.people.every((x) => !('wage' in x)))).toBe(true);
    expect(JSON.stringify(await pack(keeper))).not.toContain('1500');
  });

  it('today only, or the last seven days, as the company setting says', async () => {
    await person();
    await setting('offlineDays', 'today');
    expect((await pack(keeper)).sheets.map((s) => s.date)).toEqual([day(0)]);
    await setting('offlineDays', 'week');
    expect((await pack(keeper)).sheets.map((s) => s.date)).toEqual([0, -1, -2, -3, -4, -5, -6].map(day));
    await setting('offlineSignIn', 'no');
    expect((await pack(keeper)).afterSignIn).toBe(false);
  });

  it('none at all where the company does not keep days on phones', async () => {
    for (const mode of ['typing', 'online']) {
      await setting('offlineMode', mode);
      const r = await keeper.get('/attendance/offline');
      expect([r.status, r.body.error.code]).toEqual([409, 'offline_off']);
    }
  });

  it('nothing for someone who only looks, or for another company', async () => {
    expect((await boss.get('/attendance/offline')).status).toBe(403);
    const theirs = (await stranger.get('/attendance/offline')).body.data as OfflinePack;
    expect(theirs.sites.map((s) => s.id).filter((id) => id === A || id === B)).toEqual([]);
  });
});

describe('marks that arrive later', () => {
  it('are entered, and the same send twice enters them once', async () => {
    const a = await person(), b = await person();
    const id = randomUUID();
    const first = await send(keeper, [{ id: a, code: 'P' }, { id: b, code: 'A' }], { id, submit: true });
    expect(first.status).toBe(201);
    expect(result(first)).toMatchObject({ saved: 2, corrections: [], dropped: [], submitted: true });
    expect(first.body.data.sheet.state).toBe('frozen');
    const again = await send(keeper, [{ id: a, code: 'A' }], { id });
    expect(again.status).toBe(200);
    expect(result(again)).toEqual(result(first));
    expect(await marked(a)).toBe('P');
    expect(await admin.auditLog.count({ where: { tenantId, entity: 'attendance', action: 'submit' } })).toBe(1);
    expect((await send(other, [], { id, siteId: B })).status).toBe(409); // somebody else's send
  });

  it('submitting with somebody not marked keeps it as a draft and says how many', async () => {
    const a = await person(); await person();
    const r = result(await send(keeper, [{ id: a, code: 'P' }], { submit: true }));
    expect(r).toMatchObject({ saved: 1, submitted: false, notSubmitted: 1 });
    expect((await sheet(keeper)).state).toBe('draft');
  });

  it('somebody changed the same person meanwhile: a correction request, by default', async () => {
    const a = await person(), b = await person();
    expect((await hrMarks(a, 'HD')).status).toBe(200);
    const r = result(await send(keeper, [{ id: a, code: 'P', was: null }, { id: b, code: 'P' }]));
    expect(r).toMatchObject({ saved: 1, corrections: [{ line: 0, name: 'Worker 1' }], dropped: [] });
    expect(await marked(a)).toBe('HD');
    const t = await admin.attendanceCorrection.findFirstOrThrow({ where: { tenantId, employeeId: a } });
    expect(t).toMatchObject({ status: 'pending', fromPhone: true, oldStatusId: S.HD, newStatusId: S.P, requestedBy: 'Test t_off_keeper' });
    expect((await sheet(keeper)).people.find((p) => p.id === a)!.correction).toBe('pending');
    // HR approves it while the sheet is still open.
    const listed = (await hr.get('/attendance/corrections')).body.data.rows;
    expect(listed[0]).toMatchObject({ fromPhone: true, mayDecide: true });
    expect((await hr.post('/attendance/corrections/decide', { ids: [t.id], approve: true })).status).toBe(200);
    expect(await marked(a)).toBe('P');
    expect(await admin.auditLog.count({ where: { tenantId, entity: 'attendance', action: 'offline' } })).toBe(1);
    expect(await admin.notification.count({ where: { tenantId, kind: 'correction.asked' } })).toBeGreaterThan(0);
  });

  it('what the phone had is still there: no clash, the phone\'s marks count', async () => {
    const a = await person();
    await hrMarks(a, 'HD');
    const r = result(await send(keeper, [{ id: a, code: 'P', was: line('HD', { hours: 4 }) }]));
    expect(r).toMatchObject({ saved: 1, corrections: [] });
    expect(await marked(a)).toBe('P');
  });

  it('the other options: the phone wins, or the other change stays and the phone is told', async () => {
    const a = await person();
    await hrMarks(a, 'HD');
    await setting('offlineClash', 'latest');
    expect(result(await send(keeper, [{ id: a, code: 'P' }]))).toMatchObject({ saved: 1, corrections: [], dropped: [] });
    expect(await marked(a)).toBe('P');
    await hrMarks(a, 'HD');
    await setting('offlineClash', 'other');
    expect(result(await send(keeper, [{ id: a, code: 'A' }]))).toMatchObject({ saved: 0, corrections: [], dropped: [{ line: 0, name: 'Worker 1', why: 'clash' }] });
    expect(await marked(a)).toBe('HD');
  });

  it('a sheet locked by then: each changed line becomes a correction request; the same mark is no change', async () => {
    const a = await person(), b = await person();
    expect(result(await send(keeper, [{ id: a, code: 'P' }, { id: b, code: 'P' }], { submit: true })).submitted).toBe(true);
    const r = result(await send(keeper, [{ id: a, code: 'A', was: line('P') }, { id: b, code: 'P', was: line('P') }], { submit: true }));
    expect(r).toMatchObject({ saved: 1, corrections: [{ line: 0, name: 'Worker 1' }], submitted: true });
    expect(await admin.attendanceCorrection.findFirstOrThrow({ where: { tenantId, employeeId: a } })).toMatchObject({ status: 'pending', fromPhone: true });
    expect(await marked(a)).toBe('P');
    // A request already waits for that person.
    expect(result(await send(keeper, [{ id: a, code: 'HD', was: line('P') }])).dropped).toEqual([{ line: 0, name: 'Worker 1', why: 'waits' }]);
  });

  it('checked again: a mark the rules refuse, and somebody not at the site that day', async () => {
    const a = await person(), elsewhere = await person(B);
    await rule('attendance.halfDay', { allowed: false });
    const r = result(await send(keeper, [{ id: a, code: 'HD' }, { id: elsewhere, code: 'P' }]));
    expect(r.saved).toBe(0);
    expect(r.dropped).toEqual([{ line: 0, name: 'Worker 1', why: 'wrong', message: 'Worker 1: a half day is not allowed here.' }, { line: 1, name: '', why: 'notHere' }]);
  });

  it('rights are checked when it arrives: another site, looking only, another company', async () => {
    const a = await person();
    expect((await send(other, [{ id: a, code: 'P' }])).status).toBe(404);
    expect((await send(boss, [{ id: a, code: 'P' }])).status).toBe(403);
    expect((await send(stranger, [{ id: a, code: 'P' }])).status).toBe(404);
    await admin.site.update({ where: { id: A }, data: { isActive: false } });
    try {
      const r = await send(keeper, [{ id: a, code: 'P' }]);
      expect(r.status).toBe(400);
      expect(r.body.error).toMatchObject({ code: 'sheet_closed', details: { reason: 'siteOff' } });
    } finally { await admin.site.update({ where: { id: A }, data: { isActive: true } }); }
    expect(await admin.attendanceEntry.count({ where: { tenantId } })).toBe(0);
  });
});

describe('backups', () => {
  it('a backup from before phones sent marks still restores; what phones sent is never in a backup and stays', async () => {
    const a = await person();
    await send(keeper, [{ id: a, code: 'P' }], { submit: true });
    await send(keeper, [{ id: a, code: 'A', was: line('P') }], { submit: true }); // locked by then: a correction from the phone
    expect(await admin.attendanceCorrection.findFirstOrThrow({ where: { tenantId, employeeId: a } })).toMatchObject({ fromPhone: true });
    const ctx = { tenantId, userId: ownerId };
    const file = JSON.parse(JSON.stringify(await withContext(ctx, (tx) => exportCompany(tx, tenantId, 'manual'))));
    expect(file.tables.offline_sends).toBeUndefined(); // a phone sending again after a restore must still not enter twice
    // As a file made before Phase 5: corrections had no from_phone.
    file.columns.attendance_corrections = file.columns.attendance_corrections.filter((c: string) => c !== 'from_phone');
    for (const row of file.tables.attendance_corrections) delete row.from_phone;
    const sends = await admin.offlineSend.count({ where: { tenantId } });
    await withContext(ctx, (tx) => restoreCompany(tx, ctx, tenantId, file), { timeout: 60_000 });
    expect(await marked(a)).toBe('P');
    expect(await admin.attendanceCorrection.findFirstOrThrow({ where: { tenantId, employeeId: a } })).toMatchObject({ status: 'pending', fromPhone: false });
    expect(await admin.offlineSend.count({ where: { tenantId } })).toBe(sends);
  });
});
