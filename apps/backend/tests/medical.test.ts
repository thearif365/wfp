import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  certificateNeeded, medicalYearEnd, medicalYearStart, MODULE_KEYS, planMedicalPay, rolePermissions, tooLong,
  type MedicalDayIn, type MedicalPreview, type MedicalRow, type MedicalRegisterPage, type RuleValue, type Sheet,
} from '@wfp/shared';
import { createApp } from '../src/app';
import { withContext } from '../src/db/prisma';
import { exportCompany, restoreCompany } from '../src/modules/backups/backups.service';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

const app = createApp();
const PW = 'Md#12345';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
  put: (p: string, b: object) => request(app).put(`/api/v1${p}`).set('Authorization', auth).send(b),
  file: (p: string, bytes: Buffer) => request(app).put(`/api/v1${p}`).set('Authorization', auth).set('Content-Type', 'application/octet-stream').send(bytes),
});
type Client = ReturnType<typeof call>;
const message = (r: request.Response) => r.body.error?.message as string;

// A 1×1 PNG: a real picture, as a phone would send.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// March 2026: the 1st, 8th, 15th, 22nd and 29th are Sundays, the weekly holiday.
let tenantId = '', A = '', B = '', clerk = '';
let hr: Client, officer: Client, keeper: Client, hrB: Client, boss: Client, stranger: Client;
const U: Record<string, string> = {};
const S: Record<string, string> = {};
let n = 0;

async function person(siteId = A, category = 'staff', from = '2025-01-01') {
  n += 1;
  return (await admin.employee.create({ data: {
    tenantId, number: `M-${String(n).padStart(3, '0')}`, category, name: `Person ${n}`, designationId: clerk, joiningDate: new Date(from),
    assignments: { create: [{ siteId, fromDate: new Date(from) }] }, pay: { create: [{ fromDate: new Date(from), amount: 60000, setBy: 'Test' }] },
  } })).id;
}
const rule = (key: string, value: object) => admin.rule.create({ data: {
  tenantId, key, value, before: {}, fromDate: new Date('2020-01-01'), status: 'active', reason: 'x', createdBy: 'Test', createdById: tenantId,
} });
const report = (c: Client, employeeId: string, from: string, to: string, note = 'Fever, the doctor says rest') => c.post('/medical-leave', { employeeId, from, to, note });
const marks = async (employeeId: string) => (await admin.attendanceEntry.findMany({ where: { employeeId }, include: { status: true }, orderBy: { date: 'asc' } }))
  .map((e) => `${e.date.toISOString().slice(0, 10)} ${e.status.code}${e.medicalId ? ' medical' : ''}`);
const sheet = async (c: Client, date: string, siteId = A) => (await c.get(`/attendance/register?siteId=${siteId}&date=${date}&category=staff`)).body.data as Sheet;
const save = async (c: Client, date: string, o: { change?: Record<string, object>; mark?: string } = {}) => {
  const s = await sheet(c, date);
  return c.put('/attendance/register', { siteId: A, date, category: 'staff', version: s.version, submit: false,
    entries: s.people.map((p) => ({ employeeId: p.id, statusId: S[o.mark ?? 'P'], ...o.change?.[p.id] })) });
};
const told = async (kind: string, user: string) => admin.notification.findMany({ where: { tenantId, kind, userId: U[user] }, orderBy: { createdAt: 'asc' } });

beforeAll(async () => {
  const co = await makeCompany('T_MED', MODULE_KEYS), foreign = await makeCompany('T_MED2', MODULE_KEYS);
  tenantId = co.company.id;
  for (const c of [co, foreign]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  clerk = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  const user = async (id: string, role: string, sites: string[], tenant = tenantId) => {
    const u = await makeUser(`t_med_${id}`, PW, 'user', tenant);
    U[id] = u.id;
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId: tenant, userId: u.id, siteId, permissions: rolePermissions(role, MODULE_KEYS) } });
  };
  await user('hr', 'hr-manager', [A, B]);
  await user('officer', 'hr-officer', [A]);
  await user('keeper', 'timekeeper', [A]);
  await user('hrb', 'hr-officer', [B]);
  await user('boss', 'management', [A, B]);
  await user('stranger', 'hr-manager', [foreign.site.id], foreign.company.id);
  const all = await Promise.all(['hr', 'officer', 'keeper', 'hrb', 'boss', 'stranger'].map((u) => signIn(app, `t_med_${u}`, PW)));
  [hr, officer, keeper, hrB, boss, stranger] = all.map(call) as [Client, Client, Client, Client, Client, Client];
});
beforeEach(async () => {
  n = 0;
  await admin.attendanceEntry.deleteMany({ where: { tenantId } });
  await admin.attendanceDay.deleteMany({ where: { tenantId } });
  await admin.medicalLeave.deleteMany({ where: { tenantId } });
  await admin.leaveRequest.deleteMany({ where: { tenantId } });
  await admin.notification.deleteMany({ where: { tenantId } });
  await admin.employee.deleteMany({ where: { tenantId } });
  await admin.rule.deleteMany({ where: { tenantId } });
  await admin.companySetting.deleteMany({ where: { tenantId, key: 'fiscalYearStartMonth' } });
});
afterAll(async () => { await dropCompany('T_MED'); await dropCompany('T_MED2'); await admin.$disconnect(); });

describe('the sums', () => {
  it('which year: calendar, financial, or from the joining date', () => {
    expect(medicalYearStart('calendar', '2026-03-05', 7, '2024-05-10')).toBe('2026-01-01');
    expect(medicalYearStart('financial', '2026-03-05', 7, '2024-05-10')).toBe('2025-07-01');
    expect(medicalYearStart('financial', '2026-07-01', 7, '2024-05-10')).toBe('2026-07-01');
    expect(medicalYearStart('joining', '2026-03-05', 7, '2024-05-10')).toBe('2025-05-10');
    expect(medicalYearStart('joining', '2026-05-10', 7, '2024-05-10')).toBe('2026-05-10');
    // Joined on 29 February: the year starts on the 28th in other years.
    expect(medicalYearStart('joining', '2027-02-28', 7, '2024-02-29')).toBe('2027-02-28');
    expect(medicalYearEnd('calendar', '2026-01-01', '2024-05-10')).toBe('2026-12-31');
    expect(medicalYearEnd('financial', '2025-07-01', '2024-05-10')).toBe('2026-06-30');
    expect(medicalYearEnd('joining', '2025-05-10', '2024-05-10')).toBe('2026-05-09');
  });
  it('paid days within a limit a year or a month, and which use up ordinary leave', () => {
    const year = { from: '2026-01-01', to: '2026-12-31' };
    const d = (date: string, pay: RuleValue, usesLeave = 'no'): MedicalDayIn => ({ date, pay, usesLeave, year });
    const three = ['2026-03-02', '2026-03-03', '2026-03-04'];
    const paid = (x: ReturnType<typeof planMedicalPay>) => x.map((y) => y.paid);
    expect(paid(planMedicalPay(three.map((x) => d(x, { how: 'paid', per: 'year', days: 8 })), () => 6))).toEqual([true, true, false]);
    expect(paid(planMedicalPay(three.map((x) => d(x, { how: 'paid', per: 'none' })), () => 99))).toEqual([true, true, true]);
    expect(paid(planMedicalPay(three.map((x) => d(x, { how: 'unpaid' })), () => 0))).toEqual([false, false, false]);
    expect(paid(planMedicalPay(three.map((x) => d(x, { how: 'part', part: 50, per: 'month', days: 1 })), () => 0))).toEqual([true, false, false]);
    // A month limit starts again in the next month.
    expect(paid(planMedicalPay(['2026-03-31', '2026-04-01'].map((x) => d(x, { how: 'paid', per: 'month', days: 1 })), () => 0))).toEqual([true, true]);
    expect(planMedicalPay(three.map((x) => d(x, { how: 'paid', per: 'year', days: 1 }, 'after')), () => 0).map((y) => y.usesLeave)).toEqual([false, true, true]);
    expect(planMedicalPay(three.map((x) => d(x, { how: 'paid', per: 'none' }, 'yes')), () => 0).every((y) => y.usesLeave)).toBe(true);
  });
  it('a certificate after some days, always or never; the longest medical leave', () => {
    expect(certificateNeeded({ how: 'after', days: 2 }, '2026-03-02', '2026-03-03')).toBe(false);
    expect(certificateNeeded({ how: 'after', days: 2 }, '2026-03-02', '2026-03-04')).toBe(true);
    expect(certificateNeeded({ how: 'always' }, '2026-03-02', '2026-03-02')).toBe(true);
    expect(certificateNeeded({ how: 'never' }, '2026-03-02', '2026-04-30')).toBe(false);
    expect(tooLong({ limited: true, days: 3 }, '2026-03-02', '2026-03-05')).toBe(3);
    expect(tooLong({ limited: false }, '2026-03-02', '2026-06-05')).toBeNull();
  });
});

describe('reporting and deciding', () => {
  it('the timekeeper reports; HR is told, approves, and the days go on the register (acceptance test 8)', async () => {
    const p = await person();
    const pre = (await keeper.post('/medical-leave/preview', { employeeId: p, from: '2026-03-06', to: '2026-03-07' })).body.data as MedicalPreview;
    expect([pre.counted, pre.paid, pre.certificateNeeded, pre.problem]).toEqual([2, 2, false, null]);
    const r = await report(keeper, p, '2026-03-06', '2026-03-07');
    expect(r.status).toBe(201);
    const t = r.body.data as MedicalRow;
    expect(t).toMatchObject({ state: 'pending', days: 2, paidDays: 2, mayDecide: false, mayCancel: true, mayAttach: true, reportedBy: 'Test t_med_keeper' });
    expect(await marks(p)).toEqual([]);
    // HR at that site is told; the timekeeper, HR of another site and management are not.
    expect((await told('medical.reported', 'hr')).length).toBe(1);
    expect((await told('medical.reported', 'officer'))[0]).toMatchObject({ link: `/medical-leave?status=pending&open=${t.id}`, data: expect.objectContaining({ waiting: true, employee: 'Person 1' }) });
    for (const u of ['keeper', 'hrb', 'boss']) expect((await told('medical.reported', u)).length).toBe(0);

    expect((await keeper.post('/medical-leave/decide', { ids: [t.id], approve: true })).status).toBe(403);
    const d = await officer.post('/medical-leave/decide', { ids: [t.id], approve: true, comment: 'Get well soon' });
    expect(d.status).toBe(200);
    expect(d.body.data[0]).toMatchObject({ state: 'approved', comment: 'Get well soon', dates: [expect.objectContaining({ code: 'ML', paid: true }), expect.objectContaining({ code: 'ML' })] });
    expect(await marks(p)).toEqual(['2026-03-06 ML medical', '2026-03-07 ML medical']);
    expect((await told('medical.decided', 'keeper'))[0]?.data).toMatchObject({ approved: true, note: 'Get well soon' });
    // What HR was told is done.
    expect((await told('medical.reported', 'hr'))[0]?.readAt).not.toBeNull();
    expect(await admin.auditLog.count({ where: { tenantId, entity: 'medical', recordId: t.id, action: 'approve', userId: U.officer } })).toBe(1);
  });

  it('on the register the timekeeper cannot change it; HR can, and the medical leave is shorter', async () => {
    const p = await person();
    await report(hr, p, '2026-03-06', '2026-03-07');
    const s = await sheet(keeper, '2026-03-06');
    expect(s.people.find((x) => x.id === p)?.leave).toEqual({ fixed: true, medical: true });
    const r = await save(keeper, '2026-03-06');
    expect(r.status).toBe(400);
    expect(message(r)).toBe('Person 1 is on medical leave on this day. Ask HR to change the medical leave.');
    expect((await sheet(hr, '2026-03-06')).people.find((x) => x.id === p)?.leave).toEqual({ fixed: false, medical: true });
    expect((await save(hr, '2026-03-06')).status).toBe(200);
    const t = (await hr.get('/medical-leave?status=all')).body.data.rows[0] as MedicalRow;
    expect([t.days, t.dates.map((x) => x.date)]).toEqual([1, ['2026-03-07']]);
    // The other approvers of the site are told; who did it is not.
    expect((await told('leave.shortened', 'officer')).map((x) => [x.data, x.link])).toEqual([[
      { employee: 'Person 1', site: 'Canal Road', by: 'Test t_med_hr', medical: true, dates: ['2026-03-06'], date: '2026-03-06' }, `/medical-leave?status=approved&open=${t.id}`]]);
    expect(await told('leave.shortened', 'hr')).toEqual([]);
    // With leave.fixed off the timekeeper may change it, and HR hears of it.
    await rule('leave.fixed', { yes: false });
    expect((await sheet(keeper, '2026-03-07')).people.find((x) => x.id === p)?.leave).toEqual({ fixed: false, medical: true });
    expect((await save(keeper, '2026-03-07')).status).toBe(200);
    expect((await told('leave.shortened', 'hr')).map((x) => (x.data as { dates: string[] }).dates)).toEqual([['2026-03-07']]);
    expect(await told('leave.shortened', 'officer')).toHaveLength(2);
    expect(await told('leave.shortened', 'keeper')).toEqual([]);
    expect(await told('leave.shortened', 'hrb')).toEqual([]);
  });

  it('a certificate is needed for more than 2 days: added from the phone, then approved', async () => {
    const p = await person();
    const t = (await report(keeper, p, '2026-03-02', '2026-03-05')).body.data as MedicalRow;
    expect(t.certificateNeeded).toBe(true);
    const no = await officer.post('/medical-leave/decide', { ids: [t.id], approve: true });
    expect([no.status, message(no)]).toEqual([400, 'A medical certificate is needed for the medical leave of Person 1. Add it first, or refuse the medical leave.']);
    expect((await keeper.file(`/medical-leave/${t.id}/certificate?name=note.txt`, Buffer.from('hello'))).status).toBe(400);
    const up = await keeper.file(`/medical-leave/${t.id}/certificate?name=certificate.png`, PNG);
    expect(up.status).toBe(200);
    expect(up.body.data.certificate).toMatchObject({ name: 'certificate.png', mime: 'image/png', size: PNG.length });
    const got = await officer.get(`/medical-leave/${t.id}/certificate`);
    expect([got.status, got.headers['content-type'], got.headers['content-security-policy']]).toEqual([200, 'image/png', "default-src 'none'; sandbox"]);
    // Not listed with the person's documents.
    expect((await hr.get(`/employees/${p}`)).body.data.documents).toEqual([]);
    // Another site's HR, and another company, cannot open it.
    expect((await hrB.get(`/medical-leave/${t.id}/certificate`)).status).toBe(404);
    expect((await stranger.get(`/medical-leave/${t.id}/certificate`)).status).toBe(404);
    expect((await officer.post('/medical-leave/decide', { ids: [t.id], approve: true })).body.data[0].state).toBe('approved');
    // Replaced: the old file row goes.
    await keeper.file(`/medical-leave/${t.id}/certificate?name=again.png`, PNG);
    expect(await admin.employeeFile.count({ where: { tenantId, employeeId: p, kind: 'certificate' } })).toBe(1);
  });

  it('without approval a report goes on the register at once, also once its certificate comes', async () => {
    await rule('medical.approval', { yes: false });
    const p = await person(), q = await person();
    expect((await report(keeper, p, '2026-03-06', '2026-03-06')).body.data.state).toBe('approved');
    expect(await marks(p)).toEqual(['2026-03-06 ML medical']);
    expect((await told('medical.reported', 'hr'))[0]?.data).toMatchObject({ waiting: false });
    const t = (await report(keeper, q, '2026-03-02', '2026-03-05')).body.data as MedicalRow;
    expect(t.state).toBe('pending');
    expect((await keeper.file(`/medical-leave/${t.id}/certificate?name=c.png`, PNG)).body.data.state).toBe('approved');
    expect((await marks(q)).length).toBe(4);
    const log = await admin.auditLog.findFirst({ where: { tenantId, entity: 'medical', recordId: t.id, action: 'approve' } });
    expect(log?.after).toMatchObject({ approval: 'not needed', when: 'certificate added' });
  });

  it('own approval: HR approves its own report unless own.medical says no', async () => {
    const p = await person();
    expect((await report(officer, p, '2026-03-06', '2026-03-06')).body.data).toMatchObject({ state: 'approved', own: true });
    await rule('own.medical', { yes: false });
    const q = await person();
    const t = (await report(officer, q, '2026-03-06', '2026-03-06')).body.data as MedicalRow;
    expect(t).toMatchObject({ state: 'pending', needsOther: true });
    expect((await officer.post('/medical-leave/decide', { ids: [t.id], approve: true })).status).toBe(403);
    expect((await hr.post('/medical-leave/decide', { ids: [t.id], approve: true })).body.data[0].state).toBe('approved');
  });

  it('refused, commented, cancelled: what was on the register comes back', async () => {
    const p = await person();
    await save(hr, '2026-03-06', { change: { [p]: { remarks: 'Came late' } } });
    const t = (await report(keeper, p, '2026-03-06', '2026-03-06')).body.data as MedicalRow;
    const c = await hr.post(`/medical-leave/${t.id}/comment`, { comment: 'Send the certificate please' });
    expect(c.body.data).toMatchObject({ comment: 'Send the certificate please', commentBy: 'Test t_med_hr' });
    expect((await told('medical.decided', 'keeper'))[0]?.data).toMatchObject({ comment: true });
    expect((await keeper.post(`/medical-leave/${t.id}/comment`, { comment: 'x' })).status).toBe(403);
    expect((await hr.post('/medical-leave/decide', { ids: [t.id], approve: true })).body.data[0].dates[0].was).toMatchObject({ code: 'P', remarks: 'Came late' });
    expect(await marks(p)).toEqual(['2026-03-06 ML medical']);
    expect((await keeper.post(`/medical-leave/${t.id}/cancel`, {})).status).toBe(403);
    expect((await hr.post(`/medical-leave/${t.id}/cancel`, { reason: 'Came to work after all' })).body.data.state).toBe('cancelled');
    expect(await marks(p)).toEqual(['2026-03-06 P']);
    const u = (await report(keeper, p, '2026-03-09', '2026-03-09')).body.data as MedicalRow;
    expect((await hr.post('/medical-leave/decide', { ids: [u.id], approve: false, comment: 'Was seen at work' })).body.data[0].state).toBe('refused');
    expect((await told('medical.decided', 'keeper')).at(-1)?.data).toMatchObject({ approved: false });
    const w = (await report(keeper, p, '2026-03-10', '2026-03-10')).body.data as MedicalRow;
    expect((await keeper.post(`/medical-leave/${w.id}/cancel`, {})).body.data.state).toBe('cancelled');
  });

  it('problems are said in plain words', async () => {
    const p = await person();
    await rule('medical.longest', { limited: true, days: 3 });
    expect(message(await report(keeper, p, '2026-03-02', '2026-03-06'))).toBe('One medical leave can be at most 3 days in a row. Report the rest separately when it is known.');
    await report(keeper, p, '2026-03-02', '2026-03-03');
    expect(message(await report(keeper, p, '2026-03-03', '2026-03-04'))).toMatch(/^Person 1 already has medical leave reported from/);
    // Ordinary leave and medical leave never overlap.
    expect((await hr.post('/leave/preview', { employeeId: p, statusId: S.PL, from: '2026-03-03', to: '2026-03-03' })).body.data.problem).toMatch(/^Person 1 has medical leave reported from/);
    const q = await person();
    await hr.post('/leave', { employeeId: q, statusId: S.PL, from: '2026-03-04', to: '2026-03-04', reason: 'x' });
    expect(message(await report(keeper, q, '2026-03-04', '2026-03-04'))).toMatch(/HR must cancel that leave first\.$/);
    expect(message(await report(keeper, q, '2026-03-08', '2026-03-08'))).toBe('These are all holidays: there is no day of medical leave to count.');
    expect((await keeper.post('/medical-leave', { employeeId: q, from: '2026-03-09', to: '2026-03-09', note: '' })).status).toBe(400);
  });
});

describe('the medical leave register', () => {
  it('per person for a period: days, paid, waiting and missing certificates; only the sites one sees', async () => {
    const p = await person(), q = await person(), r = await person(B);
    expect((await report(hr, p, '2026-03-02', '2026-03-03')).body.data.state).toBe('approved');
    expect((await report(keeper, q, '2026-03-09', '2026-03-12')).body.data.state).toBe('pending');
    expect((await report(hrB, r, '2026-03-10', '2026-03-10')).status).toBe(201);
    const get = async (c: Client, more = '', from = '2026-03-01', to = '2026-03-31') => (await c.get(`/medical-leave/register?from=${from}&to=${to}${more}`)).body.data as MedicalRegisterPage;
    const march = await get(hr);
    expect(march.rows.map((x) => [x.employee.name, x.site.name, x.leaves, x.days, x.waiting, x.noCertificate])).toEqual([
      ['Person 1', 'Canal Road', 1, 2, 0, 0], ['Person 2', 'Canal Road', 0, 0, 1, 1], ['Person 3', 'Mall Road', 1, 1, 0, 0]]);
    for (const x of march.rows) expect(x.paid + x.unpaid).toBe(x.days);
    expect(march.totals).toMatchObject({ leaves: 2, days: 3, waiting: 1, noCertificate: 1 });
    expect((await get(officer)).rows.map((x) => x.employee.name)).toEqual(['Person 1', 'Person 2']);
    expect((await get(hr, `&siteId=${B}`)).rows.map((x) => x.employee.name)).toEqual(['Person 3']);
    expect((await get(hr, '&q=person 2')).rows.map((x) => x.employee.name)).toEqual(['Person 2']);
    expect((await get(hr, '&category=labor')).rows).toEqual([]);
    expect((await get(hr, '', '2026-03-03', '2026-03-03')).rows.map((x) => [x.employee.name, x.days])).toEqual([['Person 1', 1]]);
    expect((await get(stranger)).rows).toEqual([]);
    const bad = await hr.get('/medical-leave/register?from=2026-03-31&to=2026-03-01');
    expect(bad.status).toBe(400);
    expect(message(await hr.get('/medical-leave/register?from=2025-01-01&to=2026-03-01'))).toBe('Pick at most one year.');
  });
});

describe('pay and ordinary leave', () => {
  it('days over the limit of the year are unpaid; which year is a rule', async () => {
    await rule('medical.pay', { how: 'paid', per: 'year', days: 2 });
    const p = await person();
    await report(hr, p, '2026-03-02', '2026-03-03');
    expect((await report(hr, p, '2026-04-06', '2026-04-07')).body.data.paidDays).toBe(0);
    // A financial year from April: April starts a new year.
    await admin.companySetting.create({ data: { tenantId, key: 'fiscalYearStartMonth', value: 4 } });
    await rule('medical.year', { how: 'financial' });
    // The April leave stays as it was approved (unpaid); later days in April are paid again.
    expect((await hr.post('/medical-leave/preview', { employeeId: p, from: '2026-04-13', to: '2026-04-14' })).body.data.paid).toBe(2);
    const q = await person();
    await report(hr, q, '2026-03-02', '2026-03-03');
    expect((await report(hr, q, '2026-04-06', '2026-04-07')).body.data.paidDays).toBe(2);
    // Labor's medical leave is unpaid unless a rule says otherwise: the default for labor.
    await admin.rule.deleteMany({ where: { tenantId } });
    const l = await person(A, 'labor');
    expect((await report(hr, l, '2026-03-02', '2026-03-02')).body.data.paidDays).toBe(0);
  });

  it('medical leave that uses up ordinary paid leave counts in the leave balance', async () => {
    const p = await person();
    const bal = async () => (await hr.get(`/leave/balances/${p}?month=2026-03`)).body.data.months.at(-1);
    expect((await bal())?.used ?? 0).toBe(0);
    await report(hr, p, '2026-03-02', '2026-03-03');
    expect((await bal())?.used ?? 0).toBe(0);
    await rule('medical.usesLeave', { how: 'yes' });
    const q = await report(hr, p, '2026-03-09', '2026-03-10');
    expect(q.body.data.dates.map((d: { usesLeave: boolean }) => d.usesLeave)).toEqual([true, true]);
    expect((await bal())?.used).toBe(2);
  });
});

describe('who may do what', () => {
  it('rights and sites', async () => {
    const p = await person(), b = await person(B);
    expect((await boss.get('/medical-leave')).status).toBe(200);
    expect((await report(boss, p, '2026-03-06', '2026-03-06')).status).toBe(403);
    expect((await report(keeper, b, '2026-03-06', '2026-03-06')).status).toBe(404);
    expect((await report(stranger, p, '2026-03-06', '2026-03-06')).status).toBe(404);
    const t = (await report(keeper, p, '2026-03-06', '2026-03-06')).body.data as MedicalRow;
    expect((await hrB.get('/medical-leave?status=all')).body.data.total).toBe(0);
    expect((await hrB.post('/medical-leave/decide', { ids: [t.id], approve: true })).status).toBe(404);
    expect((await keeper.get('/medical-leave?mine=true&status=all')).body.data.rows.map((x: MedicalRow) => x.id)).toEqual([t.id]);
    expect((await officer.get('/medical-leave?mine=true&status=all')).body.data.total).toBe(0);
    // Search finds it for whoever may see it.
    expect((await hr.get('/search?q=M-').then((r) => r.body.data.results ?? r.body.data)).some?.((x: { type: string }) => x.type === 'medical')).not.toBe(false);
  });

  it('a timekeeper cannot correct a day of medical leave', async () => {
    const p = await person();
    await save(hr, '2026-03-06');
    await hr.put('/attendance/register', { siteId: A, date: '2026-03-06', category: 'staff', version: (await sheet(hr, '2026-03-06')).version, submit: true, entries: [] });
    await report(hr, p, '2026-03-06', '2026-03-06');
    const r = await keeper.post('/attendance/corrections', { siteId: A, date: '2026-03-06', category: 'staff', employeeId: p, statusId: S.P, reason: 'Came to work' });
    expect([r.status, message(r)]).toEqual([400, 'Person 1 is on medical leave on this day. Ask HR to change the medical leave.']);
  });
});

// Last in this file: a restore signs everybody out.
describe('a backup', () => {
  it('keeps leave, medical leave, certificates and their marks; one from before Phase 6 still restores', async () => {
    const owner = (await makeUser('t_med_owner', PW, 'company_owner', tenantId)).id, ctx = { tenantId, userId: owner };
    const p = await person(), q = await person();
    const t = (await report(keeper, p, '2026-03-02', '2026-03-05')).body.data as MedicalRow;
    expect((await keeper.file(`/medical-leave/${t.id}/certificate?name=c.png`, PNG)).status).toBe(200);
    expect((await officer.post('/medical-leave/decide', { ids: [t.id], approve: true })).status).toBe(200);
    expect((await hr.post('/leave', { employeeId: q, statusId: S.PL, from: '2026-03-10', to: '2026-03-10', reason: 'Family' })).status).toBe(201);
    const before = [await marks(p), await marks(q)];
    expect(before[0]).toHaveLength(4);
    const made = JSON.stringify(await withContext(ctx, (tx) => exportCompany(tx, tenantId, 'manual')));

    await withContext(ctx, (tx) => restoreCompany(tx, ctx, tenantId, JSON.parse(made)), { timeout: 60_000 });
    expect([await marks(p), await marks(q)]).toEqual(before);
    expect(await admin.medicalLeave.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ status: 'approved', certificateId: expect.any(String) });
    expect(await admin.employeeFile.count({ where: { tenantId, kind: 'certificate' } })).toBe(1);
    expect(await admin.leaveRequest.count({ where: { tenantId, status: 'approved' } })).toBe(1);
    expect(await admin.attendanceEntry.count({ where: { tenantId, leaveId: { not: null } } })).toBe(1);

    // As a file made before Phase 6: no leave or medical leave tables, register lines without leave_id and medical_id, no certificates.
    const old = JSON.parse(made);
    for (const name of ['leave_requests', 'leave_adjustments', 'medical_leaves']) { delete old.tables[name]; delete old.columns[name]; }
    old.columns.attendance_entries = old.columns.attendance_entries.filter((c: string) => c !== 'leave_id' && c !== 'medical_id');
    for (const row of old.tables.attendance_entries) { delete row.leave_id; delete row.medical_id; }
    old.tables.employee_files = old.tables.employee_files.filter((r: { kind: string }) => r.kind !== 'certificate');
    await withContext(ctx, (tx) => restoreCompany(tx, ctx, tenantId, old), { timeout: 60_000 });
    expect(await marks(p)).toEqual(before[0]!.map((m) => m.replace(' medical', '')));
    expect(await admin.medicalLeave.count({ where: { tenantId } })).toBe(0);
    expect(await admin.leaveRequest.count({ where: { tenantId } })).toBe(0);
  });
});
