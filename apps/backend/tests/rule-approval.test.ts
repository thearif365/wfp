import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, MODULE_KEYS, payPeriod, readingDay, rolePermissions, ruleDef, rulesFor, todayIn, type DatedRule, type RuleValue } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// ---- Without a database: on which day a rule is read, and what it stands above ----

let seq = 0;
const dated = (key: string, value: RuleValue, more: Partial<DatedRule> = {}): DatedRule => ({ id: String(++seq), key, value, category: null, projectId: null, siteId: null, employeeId: null, from: '2026-01-01', to: null, ...more });

describe('the day a rule is read', () => {
  const stays = [{ siteId: 'a', projectId: 'p', from: '2026-03-05', to: '2026-04-09' }, { siteId: 'b', projectId: 'q', from: '2026-04-10', to: '2026-04-20' }, { siteId: 'b', projectId: 'q', from: '2026-04-25', to: null }];
  const worker = { category: 'labor' as const, employeeId: 'e', stays };
  const read = (key: string, date: string, rows: DatedRule[] = []) => { const r = readingDay(rows, ruleDef(key)!, worker, date); return r && `${r.on} ${r.who.siteId}`; };
  it('a day rule on the day itself, at the site of that day', () => {
    expect(['2026-04-09', '2026-04-10'].map((d) => read('hours.standard', d))).toEqual(['2026-04-09 a', '2026-04-10 b']);
    expect(['2026-03-04', '2026-04-22'].map((d) => read('hours.standard', d))).toEqual([null, null]);
  });
  it('a rule for a pay period on its first day, or the first day of work in it', () => {
    expect(read('leave.monthly', '2026-04-12')).toBe('2026-04-01 a'); // moved in the middle of the period
    expect(read('leave.monthly', '2026-03-10')).toBe('2026-03-05 a'); // joined in it
    expect(read('leave.monthly', '2026-04-28')).toBe('2026-04-16 b'); // was away for some days in it
    expect(read('leave.monthly', '2026-04-12', [dated('labor.schedule', { how: 'weekly', weekday: '1' })])).toBe('2026-04-06 a');
  });
  it('lists the rules that fit, the strongest first', () => {
    const rows = [dated('hours.standard', { hours: 9 }), dated('hours.standard', { hours: 10 }, { employeeId: 'e' }), dated('hours.standard', { hours: 7 }, { siteId: 'a' }), dated('hours.standard', { hours: 6 }, { siteId: 'z' })];
    expect(rulesFor(rows, 'hours.standard', { category: 'labor', siteId: 'a', projectId: 'p', employeeId: 'e' }, '2026-04-01').map((r) => r.value.hours)).toEqual([10, 7, 9]);
  });
});

// ---- On the server ----

process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-test-'));
const app = createApp();
const PW = 'Ra#12345';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
  upload: (p: string, b: Buffer) => request(app).post(`/api/v1${p}`).set('Authorization', auth).set('Content-Type', 'application/gzip').send(b),
  del: (p: string) => request(app).delete(`/api/v1${p}`).set('Authorization', auth),
});
type Client = ReturnType<typeof call>;
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);
const message = (r: request.Response) => r.body.error?.message as string;
let tenantId = '', A = '', B = '', P = '', worker = '', clerk = '', ownerId = '';
let hr: Client, boss: Client, asker: Client, atA: Client, noBack: Client, keeper: Client, owner: Client, stranger: Client;

const turn = (key: string, yes: boolean) => admin.rule.create({ data: { tenantId, key, value: { yes }, before: { yes: !yes }, fromDate: new Date(day(0)), status: 'active', reason: 'x', createdBy: 'Test', createdById: ownerId } });
const rule = (more: object = {}) => ({ key: 'hours.standard', scope: 'company', value: { hours: 9 }, from: day(10), reason: 'Longer days', ...more });
const ask = async (more: object = {}, by = asker) => {
  const r = await by.post('/rules', rule(more));
  if (r.status !== 201 || !r.body.data.waiting) throw new Error(message(r) ?? 'It did not wait');
  return r.body.data.id as string;
};
const decide = (id: string, by = hr, approve = true, note?: string) => by.post(`/rules/requests/${id}/decide`, { approve, note });
const active = (key = 'hours.standard') => admin.rule.findMany({ where: { tenantId, key, status: 'active' }, orderBy: { fromDate: 'asc' } });
const requests = async (by = hr) => (await by.get('/rules')).body.data.requests as { id: string; status: string; mayDecide: boolean; needsOther: boolean; mayCancel: boolean }[];
const log = (entity: string) => admin.auditLog.findFirstOrThrow({ where: { tenantId, entity }, orderBy: { createdAt: 'desc' } });

beforeAll(async () => {
  const co = await makeCompany('T_RAP', MODULE_KEYS), other = await makeCompany('T_RAP2', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  P = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Tower', statusId } })).id;
  const site = async (code: string) => (await admin.site.create({ data: { tenantId, code, name: `Site ${code}`, projectId: P } })).id;
  A = await site('AA'); B = await site('BB');
  const person = async (number: string, category: string, code: string, stays: [string, number, number | null][]) => (await admin.employee.create({ data: {
    tenantId, number, category, name: `Person ${number}`, designationId: (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code } })).id, joiningDate: new Date(day(stays[0]![1])),
    assignments: { create: stays.map(([siteId, from, to]) => ({ siteId, fromDate: new Date(day(from)), toDate: to === null ? null : new Date(day(to)) })) },
  } })).id;
  worker = await person('L-1', 'labor', 'MASON', [[B, -400, -101], [A, -100, null]]);
  clerk = await person('S-1', 'staff', 'ENGINEER', [[A, -40, null]]);
  const make = async (id: string, permissions: string[], sites: string[]) => {
    const u = await makeUser(`t_rap_${id}`, PW, 'user', tenantId);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions } });
  };
  const manager = rolePermissions('hr-manager', MODULE_KEYS), all = [co.site.id, A, B], without = (...keys: string[]) => manager.filter((k) => !keys.includes(k));
  await make('hr', manager, all);
  await make('boss', without('rules.change'), all);
  await make('asker', without('rules.approve'), all);
  await make('ata', manager, [A]);
  await make('noback', without('entry.backdate'), all);
  await make('keeper', rolePermissions('timekeeper', MODULE_KEYS), [A]);
  ownerId = (await makeUser('t_rap_owner', PW, 'company_owner', tenantId)).id;
  await makeUser('t_rap_other', PW, 'company_owner', other.company.id);
  [hr, boss, asker, atA, noBack, keeper, owner, stranger] = (await Promise.all(['hr', 'boss', 'asker', 'ata', 'noback', 'keeper', 'owner', 'other'].map((u) => signIn(app, `t_rap_${u}`, PW)))).map(call) as [Client, Client, Client, Client, Client, Client, Client, Client];
});
beforeEach(async () => { await admin.ruleRequest.deleteMany({ where: { tenantId } }); await admin.rule.deleteMany({ where: { tenantId } }); await admin.user.updateMany({ where: { tenantId }, data: { isActive: true } }); });
afterAll(async () => { fs.rmSync(process.env.BACKUP_DIR!, { recursive: true, force: true }); await dropCompany('T_RAP'); await dropCompany('T_RAP2'); await admin.$disconnect(); });

describe('approval of rule changes', () => {
  it('off at the start: a change counts at once', async () => {
    expect((await asker.post('/rules', rule())).body.data.waiting).toBe(false);
    expect(await active()).toHaveLength(1);
    expect((await hr.get('/rules')).body.data).toMatchObject({ approval: false, requests: [] });
  });

  it('on: a change counts for nothing until somebody says yes, then shows both names', async () => {
    await turn('rules.approval', true);
    const id = await ask({ scope: 'site', scopeId: A, category: 'labor', to: day(20) });
    expect(await active()).toEqual([]);
    expect(await requests()).toMatchObject([{ id, status: 'pending', key: 'hours.standard', place: 'Site AA', category: 'labor', value: { hours: 9 }, now: { hours: 8 }, from: day(10), to: day(20), by: 'Test t_rap_asker', mayDecide: true, mayCancel: true, needsOther: false }]);
    expect(await requests(asker)).toMatchObject([{ mayDecide: false, mayCancel: true }]);
    expect((await decide(id, asker)).status).toBe(403);
    expect((await decide(id, boss)).status).toBe(200); // approving does not need the right to change
    expect(await active()).toMatchObject([{ siteId: A, category: 'labor', value: { hours: 9 }, createdBy: 'Test t_rap_asker', decidedBy: 'Test t_rap_boss' }]);
    expect((await hr.get('/rules')).body.data.rows[0]).toMatchObject({ by: 'Test t_rap_asker', decidedBy: 'Test t_rap_boss' });
    expect((await log('rule')).after).toMatchObject({ askedBy: 'Test t_rap_asker', value: '9 hours' });
    expect(await log('rule_request')).toMatchObject({ action: 'approve', after: { status: 'approved', request: 'New value' } });
    expect((await decide(id)).status).toBe(409);
    expect(await requests()).toEqual([]);
  });

  it('ending a rule and removing a planned one wait too', async () => {
    const now = (await asker.post('/rules', rule({ from: day(0) }))).body.data.id, later = (await asker.post('/rules', rule({ key: 'overtime.most', value: { limited: false } }))).body.data.id;
    await turn('rules.approval', true);
    const end = (await asker.post(`/rules/${now}/end`, { lastDay: day(5), reason: 'Over' })).body.data;
    const remove = (await asker.del(`/rules/${later}`)).body.data;
    expect([end.waiting, remove.waiting]).toEqual([true, true]);
    expect([(await active())[0]!.toDate, (await active('overtime.most')).length]).toEqual([null, 1]);
    expect((await requests()).map((r) => (r as unknown as { action: string }).action).sort()).toEqual(['end', 'remove']);
    expect((await decide(end.id)).status).toBe(200);
    expect((await decide(remove.id)).status).toBe(200);
    expect((await active())[0]).toMatchObject({ toDate: new Date(day(5)), note: 'Over' });
    expect(await active('overtime.most')).toEqual([]);
  });

  it('refusing leaves everything as it was, with the note; withdrawing is for who asked or may change', async () => {
    await turn('rules.approval', true);
    const id = await ask();
    expect((await decide(id, hr, false, 'Not this year')).status).toBe(200);
    expect(await active()).toEqual([]);
    expect(await requests()).toMatchObject([{ status: 'refused', note: 'Not this year', decidedBy: 'Test t_rap_hr', mayDecide: false, mayCancel: false }]);
    const two = await ask();
    expect((await boss.post(`/rules/requests/${two}/cancel`)).status).toBe(403);
    expect((await asker.post(`/rules/requests/${two}/cancel`)).status).toBe(200);
    expect((await decide(two)).status).toBe(409);
  });

  it('a mistake or contradiction is refused when asking; one change at a time waits for the same rule and place', async () => {
    await turn('rules.approval', true);
    expect(message(await asker.post('/rules', rule({ value: { hours: 21 } })))).toContain('more than a day has');
    expect(message(await asker.post('/rules', rule({ value: { hours: 'x' } })))).toContain('enter a number');
    expect((await atA.post('/rules', rule())).status).toBe(403);
    await ask();
    expect(message(await asker.post('/rules', rule({ value: { hours: 10 } })))).toContain('already waits for approval, asked for by Test t_rap_asker');
    await ask({ scope: 'site', scopeId: A });
    await ask({ category: 'labor' });
    expect(await requests()).toHaveLength(3);
    const both = await Promise.all([1, 2].map(() => asker.post('/rules', rule({ scope: 'site', scopeId: B }))));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('everything is checked again when it is approved', async () => {
    await turn('rules.approval', true);
    const id = await ask({ value: { hours: 15 } });
    expect((await hr.post('/rules', rule({ key: 'overtime.most', value: { limited: true, hours: 12 }, from: day(0), approve: true }))).body.data.waiting).toBe(false);
    expect(message(await decide(id))).toContain('more than a day has');
    expect(await requests()).toMatchObject([{ status: 'pending' }]);
    // The day has passed while it waited.
    const old = await ask({ key: 'overtime.approval', value: { yes: false }, from: day(0) });
    await admin.ruleRequest.update({ where: { id: old }, data: { fromDate: new Date(day(-3)) } });
    expect(message(await decide(old, noBack))).toContain('The first day has passed');
    expect((await decide(old)).status).toBe(200);
  });

  it('two people approving at once save it once', async () => {
    await turn('rules.approval', true);
    const id = await ask();
    expect((await Promise.all([hr, boss].map((u) => decide(id, u)))).map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await active()).toHaveLength(1);
  });

  it('switching approval off again needs approval itself, for the whole company only', async () => {
    await turn('rules.approval', true);
    const off = { key: 'rules.approval', value: { yes: false }, from: day(0) };
    const id = await ask({ ...off, category: 'labor' });
    expect((await admin.ruleRequest.findUniqueOrThrow({ where: { id } })).category).toBeNull(); // never for labor alone
    expect((await hr.get('/rules')).body.data.approval).toBe(true);
    await decide(id);
    expect((await hr.get('/rules')).body.data.approval).toBe(false);
    expect((await asker.post('/rules', rule())).body.data.waiting).toBe(false);
    expect(message(await hr.post('/rules', rule({ ...off, scope: 'site', scopeId: A })))).toContain('same for the whole company');
  });
});

describe('approving your own rule change', () => {
  it('allowed at the start, in one step or later, and the log says so', async () => {
    await turn('rules.approval', true);
    expect((await hr.post('/rules', rule({ approve: true }))).body.data.waiting).toBe(false);
    expect(await active()).toMatchObject([{ createdBy: 'Test t_rap_hr', decidedBy: 'Test t_rap_hr' }]);
    expect((await log('rule')).after).toMatchObject({ ownRequest: true });
    expect((await decide(await ask({ from: day(20), value: { hours: 10 } }, hr))).status).toBe(200);
    expect((await log('rule_request')).after).toMatchObject({ ownRequest: true });
    expect(message(await asker.post('/rules', rule({ from: day(30), approve: true })))).toContain('Send it for approval instead');
  });

  it('switched off: somebody else must approve, unless nobody else can', async () => {
    await turn('rules.approval', true);
    await turn('own.rules', false);
    expect(message(await hr.post('/rules', rule({ approve: true })))).toContain('Someone else must approve');
    const id = await ask({}, hr);
    expect(await requests()).toMatchObject([{ mayDecide: true, needsOther: true }]);
    expect((await hr.get('/rules')).body.data.mayApproveCompany).toBe(false);
    expect(message(await decide(id))).toContain('yourself');
    expect((await decide(id, hr, false)).status).toBe(200); // saying no to yourself is always fine
    const two = await ask({}, hr);
    await admin.user.updateMany({ where: { tenantId, loginId: { in: ['t_rap_owner', 't_rap_boss', 't_rap_noback'] } }, data: { isActive: false } });
    // "ata" may approve at one site only, "asker" not at all: for the company nobody else is left, for site A somebody is.
    expect(await requests()).toMatchObject([{ needsOther: false }, {}]);
    expect((await hr.get('/rules')).body.data.sites.map((s: { name: string; mayApprove: boolean }) => [s.name, s.mayApprove])).toContainEqual(['Site AA', false]);
    expect((await decide(two)).status).toBe(200);
  });
});

describe('who sees what', () => {
  it('a change that waits is seen where its rule would be, and by nobody else', async () => {
    await turn('rules.approval', true);
    const b = await ask({ scope: 'site', scopeId: B }), one = await ask({ scope: 'employee', scopeId: worker });
    expect((await requests(atA)).map((r) => r.id)).toEqual([one]);
    expect((await decide(b, atA)).status).toBe(404);
    expect((await atA.post(`/rules/requests/${b}/cancel`)).status).toBe(404);
    expect((await decide(one, atA)).status).toBe(200);
    expect((await decide(b, stranger)).status).toBe(404);
    expect((await stranger.get('/rules')).body.data.requests).toEqual([]);
    expect((await decide(b, keeper)).status).toBe(403);
    expect(message(await owner.del(`/sites/${B}`))).toBeTruthy();
  });
});

describe('which rule applies', () => {
  const look = async (id: string, date = day(0), by = hr) => (await by.get(`/rules/person/${id}?date=${date}`)).body.data;
  const of = async (key: string, id = worker, date?: string, by?: Client) => (await look(id, date, by)).rules.find((r: { key: string }) => r.key === key);
  const save = async (more: object) => { const r = await hr.post('/rules', rule({ from: day(0), ...more })); if (r.status !== 201) throw new Error(message(r)); };

  it('gives the value, where it comes from, and what it stands above', async () => {
    expect(await of('hours.standard')).toEqual({ key: 'hours.standard', on: day(0), hidden: false, value: { hours: 8 }, from: null, above: [] });
    await save({ value: { hours: 9 } });
    await save({ scope: 'project', scopeId: P, value: { hours: 10 } });
    await save({ scope: 'site', scopeId: A, category: 'labor', value: { hours: 7 }, reason: 'Heat' });
    await save({ scope: 'site', scopeId: B, value: { hours: 6 } });
    const r = await of('hours.standard');
    expect(r).toMatchObject({ value: { hours: 7 }, from: { scope: 'site', place: 'Site AA', category: 'labor', reason: 'Heat', by: 'Test t_rap_hr', from: day(0), to: null } });
    expect(r.above.map((x: { place: string; value: object }) => [x.place, x.value])).toEqual([['Tower', { hours: 10 }], ['Whole company', { hours: 9 }], ['Starting value', { hours: 8 }]]);
    expect(await of('hours.standard', clerk)).toMatchObject({ value: { hours: 10 }, from: { scope: 'project' } });
    expect((await of('hours.standard', worker, day(-1))).from).toBeNull();
    await save({ scope: 'employee', scopeId: worker, value: { hours: 5 } });
    expect(await of('hours.standard')).toMatchObject({ value: { hours: 5 }, from: { scope: 'employee', place: 'Person L-1 (L-1)' } });
  });

  it('shows only the rules of that kind of worker, and not the company\'s own ways of working', async () => {
    const keys = (await look(worker)).rules.map((r: { key: string }) => r.key);
    expect(keys).toContain('labor.schedule');
    for (const k of ['staff.divisor', 'rules.approval', 'own.rules']) expect(keys).not.toContain(k);
    expect((await look(clerk)).rules.map((r: { key: string }) => r.key)).toContain('staff.divisor');
  });

  it('reads a rule for the pay period on its first day, and a change that waits not at all', async () => {
    const p = payPeriod({ how: 'halves', firstEnds: 15 }, day(0));
    expect((await of('leave.monthly')).on).toBe(p.from);
    await turn('rules.approval', true);
    await ask({ value: { hours: 11 }, from: day(0) });
    expect((await of('hours.standard')).value).toEqual({ hours: 8 });
  });

  it('follows the person to the site of that day, and tells nothing of a site one may not see', async () => {
    await save({ scope: 'site', scopeId: B, value: { hours: 6 }, from: day(-300), reason: 'Secret' });
    expect(await look(worker, day(-200))).toMatchObject({ site: 'Site BB', project: 'Tower', working: true });
    expect((await of('hours.standard', worker, day(-200))).value).toEqual({ hours: 6 });
    const seen = await look(worker, day(-200), atA);
    expect(seen).toMatchObject({ site: 'Another site', project: null, day: null });
    expect(seen.rules.every((r: { hidden: boolean; value: null }) => r.hidden && r.value === null)).toBe(true);
    expect(JSON.stringify(seen)).not.toMatch(/Site BB|Secret/);
  });

  it('says what kind of day it is, and when somebody was not working', async () => {
    let sunday = day(0);
    while (new Date(`${sunday}T00:00:00Z`).getUTCDay() !== 0) sunday = addDays(sunday, -1);
    expect((await look(worker, sunday)).day).toEqual({ kind: 'weekly', holiday: null, paid: false });
    expect((await look(clerk, addDays(sunday, 1))).day).toEqual({ kind: 'work' });
    await admin.publicHoliday.create({ data: { tenantId, name: 'Eid', fromDate: new Date(addDays(sunday, 1)), toDate: new Date(addDays(sunday, 1)) } });
    expect((await look(clerk, addDays(sunday, 1))).day).toEqual({ kind: 'public', holiday: 'Eid', paid: true });
    expect(await look(clerk, day(-41))).toMatchObject({ working: false, rules: [], person: { firstDay: day(-40), lastDay: null } });
    expect((await hr.get(`/rules/person/${worker}?date=2026-02-31`)).status).toBe(400);
  });

  it('is for those who see the rules and the person', async () => {
    expect((await keeper.get(`/rules/person/${worker}?date=${day(0)}`)).status).toBe(403);
    expect((await stranger.get(`/rules/person/${worker}?date=${day(0)}`)).status).toBe(404);
  });
});

// Last: a restore signs everyone else out.
describe('a company backup', () => {
  const what = async () => JSON.stringify([
    await admin.rule.findMany({ where: { tenantId }, orderBy: { id: 'asc' } }), await admin.ruleRequest.findMany({ where: { tenantId }, orderBy: { id: 'asc' } }),
    await admin.attendanceStatus.findMany({ where: { tenantId }, orderBy: { id: 'asc' } }), await admin.publicHoliday.findMany({ where: { tenantId }, orderBy: { id: 'asc' } }),
  ]);
  it('brings rules, their history, waiting changes, statuses and holidays back as they were', async () => {
    expect((await owner.post('/rules', rule({ value: { hours: 6 }, from: day(20), to: day(30) }))).status).toBe(201); // temporary: rows that refer to each other
    expect((await owner.post('/rules', rule())).status).toBe(201);
    await turn('rules.approval', true);
    await ask({ scope: 'site', scopeId: A, value: { hours: 7 } });
    await admin.publicHoliday.create({ data: { tenantId, name: 'Founding day', fromDate: new Date(day(5)), toDate: new Date(day(5)), labor: 'rule', staff: 'paid', expected: false } });
    await admin.attendanceStatus.updateMany({ where: { tenantId, code: 'P' }, data: { name: 'At work' } });
    const before = await what(), made = (await owner.post('/backups')).body.data;
    await admin.ruleRequest.deleteMany({ where: { tenantId } }); await admin.rule.deleteMany({ where: { tenantId } });
    await admin.attendanceStatus.deleteMany({ where: { tenantId } }); await admin.publicHoliday.deleteMany({ where: { tenantId } });
    expect((await owner.post(`/backups/${made.name}/restore?wait=true`)).status).toBe(200);
    expect(await what()).toBe(before);
  });

  it('from before the rules existed gets the attendance statuses, and keeps what was chosen for site transfers', async () => {
    const made = (await owner.post('/backups')).body.data;
    const old = JSON.parse(gunzipSync(fs.readFileSync(path.join(process.env.BACKUP_DIR!, 'companies', tenantId, made.name))).toString());
    for (const t of ['rules', 'rule_requests', 'attendance_statuses', 'public_holidays']) { delete old.tables[t]; delete old.columns[t]; }
    old.columns.company_settings = ['tenant_id', 'key', 'value'];
    old.tables.company_settings = [{ tenant_id: tenantId, key: 'transferApproval', value: 'never' }, { tenant_id: tenantId, key: 'transferOwnApproval', value: 'other' }, { tenant_id: tenantId, key: 'decimals', value: 0 }];
    const r = await owner.upload('/backups/restore?wait=true', gzipSync(JSON.stringify(old)));
    expect(message(r)).toBeUndefined();
    expect(await admin.attendanceStatus.count({ where: { tenantId } })).toBeGreaterThan(5);
    expect((await active('transfer.approval')).map((x) => x.value)).toEqual([{ how: 'never' }]);
    expect((await active('own.transfer')).map((x) => x.value)).toEqual([{ yes: false }]);
    expect((await admin.companySetting.findMany({ where: { tenantId } })).map((x) => x.key)).toEqual(['decimals']);
  });
});
