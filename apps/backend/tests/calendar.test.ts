import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, DAY_KIND_KEYS, dayKind, DEFAULT_STATUSES, holidaySuggestions, MODULE_KEYS, missingMeanings, rolePermissions, STATUS_MEANINGS, todayIn, ruleDef, type DatedRule, type Holiday, type RuleValue } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// ---- Without a database: is a date a working day, and is it paid? ----

const rule = (key: string, value: RuleValue, more: Partial<DatedRule> = {}): DatedRule => ({ id: key, key, value, category: null, projectId: null, siteId: null, employeeId: null, from: '2026-01-01', to: null, ...more });
const off = (from: string, more: Partial<Holiday> = {}): Holiday => ({ id: from, name: 'Eid', nameUr: null, from, to: from, projectId: null, siteId: null, labor: 'rule', staff: 'rule', expected: false, ...more });
const at = { siteId: 's', projectId: 'p' };
const labor = { category: 'labor' as const, ...at }, staff = { category: 'staff' as const, ...at };
const SUNDAY = '2027-01-03', MONDAY = '2027-01-04';

describe('what kind of day it is', () => {
  it('a working day, the weekly holiday and a public one, paid as the starting rules say', () => {
    expect(dayKind([], [], labor, MONDAY)).toEqual({ kind: 'work' });
    expect(dayKind([], [], labor, SUNDAY)).toEqual({ kind: 'weekly', holiday: null, paid: false });
    expect(dayKind([], [], staff, SUNDAY)).toEqual({ kind: 'weekly', holiday: null, paid: true });
    expect(dayKind([], [off(MONDAY)], labor, MONDAY)).toEqual({ kind: 'public', holiday: 'Eid', paid: true });
    expect(dayKind([], [off('2027-01-04', { to: '2027-01-06' })], labor, '2027-01-06')).toMatchObject({ kind: 'public' });
    expect(dayKind([], [off('2027-01-04', { to: '2027-01-06' })], labor, '2027-01-07')).toEqual({ kind: 'work' });
  });
  it('every option of the holiday rules', () => {
    expect(dayKind([rule('labor.weeklyHoliday', { how: 'paid' })], [], labor, SUNDAY)).toMatchObject({ paid: true });
    expect(dayKind([rule('labor.weeklyHoliday', { how: 'around' })], [], labor, SUNDAY)).toMatchObject({ paid: 'around' });
    expect(dayKind([rule('staff.holidays', { weekly: false, public: true })], [off(MONDAY)], staff, SUNDAY)).toMatchObject({ kind: 'weekly', paid: false });
    expect(dayKind([rule('staff.holidays', { weekly: true, public: false })], [off(MONDAY)], staff, MONDAY)).toMatchObject({ kind: 'public', paid: false });
    expect(dayKind([rule('labor.publicHoliday', { yes: false })], [off(MONDAY)], labor, MONDAY)).toMatchObject({ kind: 'public', paid: false });
    expect(dayKind([rule('week.holidays', { days: [1] }, { siteId: 's' })], [], labor, MONDAY)).toMatchObject({ kind: 'weekly' });
    expect(dayKind([rule('week.holidays', { days: [] })], [], labor, SUNDAY)).toEqual({ kind: 'work' });
  });
  it('payroll may give it only the rules it reads (DAY_KIND_KEYS)', () => {
    for (const k of DAY_KIND_KEYS) expect(ruleDef(k)).toBeDefined();
    const all = [rule('labor.weeklyHoliday', { how: 'paid' }), rule('staff.holidays', { weekly: false, public: false }), rule('week.both', { how: 'weekly' }), rule('hours.standard', { hours: 9 })];
    const only = all.filter((r) => DAY_KIND_KEYS.includes(r.key));
    for (const who of [labor, staff]) for (const d of [SUNDAY, MONDAY]) expect(dayKind(only, [off(SUNDAY)], who, d)).toEqual(dayKind(all, [off(SUNDAY)], who, d));
  });
  it('a holiday can be paid, unpaid or a working day whatever the rules say', () => {
    const h = off(MONDAY, { labor: 'unpaid', staff: 'none' });
    expect(dayKind([], [h], labor, MONDAY)).toMatchObject({ kind: 'public', paid: false });
    expect(dayKind([], [h], staff, MONDAY)).toEqual({ kind: 'work' });
    expect(dayKind([rule('labor.publicHoliday', { yes: false })], [off(MONDAY, { labor: 'paid' })], labor, MONDAY)).toMatchObject({ paid: true });
  });
  it('the site\'s holiday counts before the project\'s, and that before the company\'s', () => {
    const company = off(MONDAY, { name: 'C' }), project = off(MONDAY, { name: 'P', projectId: 'p' }), site = off(MONDAY, { name: 'S', siteId: 's', labor: 'none' });
    expect(dayKind([], [project, company], labor, MONDAY)).toMatchObject({ holiday: 'P' });
    expect(dayKind([], [company, project, site], labor, MONDAY)).toEqual({ kind: 'work' }); // this site works
    expect(dayKind([], [company, project, site], staff, MONDAY)).toMatchObject({ holiday: 'S' });
    expect(dayKind([], [company, project, site], { category: 'labor', siteId: 'x', projectId: 'y' }, MONDAY)).toMatchObject({ holiday: 'C' });
  });
  it('a public holiday on the weekly holiday: the rule says which one counts', () => {
    expect(dayKind([], [off(SUNDAY)], labor, SUNDAY)).toEqual({ kind: 'weekly', holiday: null, paid: false });
    expect(dayKind([rule('week.both', { how: 'public' })], [off(SUNDAY)], labor, SUNDAY)).toEqual({ kind: 'public', holiday: 'Eid', paid: true });
  });
});

describe('suggestions and starting statuses', () => {
  it('the usual holidays of a year, with the ones that follow the moon', () => {
    const in2025 = holidaySuggestions(2025);
    expect(in2025.find((h) => h.name === 'Eid-ul-Fitr')).toMatchObject({ from: '2025-03-31', to: '2025-04-02', expected: true }); // as it was in Pakistan
    expect(in2025.find((h) => h.name === 'Eid-ul-Adha')!.from).toBe('2025-06-07');
    expect(in2025.find((h) => h.name === 'Independence Day')).toMatchObject({ from: '2025-08-14', expected: false });
    for (let y = 2025; y < 2060; y += 1) {
      const list = holidaySuggestions(y);
      expect(list.every((h) => h.from.startsWith(`${y}-`) && h.to >= h.from)).toBe(true);
      const add = list.filter((h) => !h.within); // what is offered with a tick never overlaps, or the whole year would be refused
      expect(add.every((h, i) => !i || add[i - 1]!.to < h.from), String(y)).toBe(true);
      expect(new Set(add.map((h) => h.name)).size).toBeGreaterThanOrEqual(9);
    }
    expect(holidaySuggestions(2026).find((h) => h.name === 'Pakistan Day')!.within).toBe('Eid-ul-Fitr');
  });
  it('the starting statuses cover every meaning, in both languages', () => {
    expect(missingMeanings(DEFAULT_STATUSES.map((s) => ({ ...s, category: 'both', isActive: true })))).toEqual([]);
    expect(DEFAULT_STATUSES.map((s) => s.meaning)).toEqual(STATUS_MEANINGS.map((m) => m.value));
    expect(DEFAULT_STATUSES.every((s) => /[\u0600-\u06FF]/.test(s.nameUr!))).toBe(true);
  });
});

// ---- Through the API ----

const app = createApp();
const PW = 'Ca#12345';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
  put: (p: string, b: object) => request(app).put(`/api/v1${p}`).set('Authorization', auth).send(b),
  del: (p: string) => request(app).delete(`/api/v1${p}`).set('Authorization', auth),
});
type Client = ReturnType<typeof call>;
const message = (r: request.Response) => r.body.error?.message as string;
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);
let tenantId = '', A = '', P = '';
let hr: Client, atA: Client, officer: Client, keeper: Client, noBack: Client, stranger: Client, owner: Client;
const eid = (more: object = {}) => ({ name: 'Eid', nameUr: 'عید', from: day(10), to: day(12), scope: 'company', ...more });
const add = (list: object[], by = hr) => by.post('/holidays', { holidays: list });

beforeAll(async () => {
  const co = await makeCompany('T_CAL', MODULE_KEYS), other = await makeCompany('T_CAL2', MODULE_KEYS);
  tenantId = co.company.id;
  for (const id of [tenantId, other.company.id]) await admin.$transaction((tx) => provisionCompany(tx, id));
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  P = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Tower', statusId } })).id;
  const site = async (code: string) => (await admin.site.create({ data: { tenantId, code, name: `Site ${code}`, projectId: P } })).id;
  A = await site('AA'); const B = await site('BB');
  const make = async (id: string, permissions: string[], sites: string[]) => {
    const u = await makeUser(`t_cal_${id}`, PW, 'user', tenantId);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions } });
  };
  const manager = rolePermissions('hr-manager', MODULE_KEYS), every = [co.site.id, A, B];
  await make('hr', manager, every);
  await make('ata', manager, [A]);
  await make('officer', rolePermissions('hr-officer', MODULE_KEYS), every);
  await make('keeper', rolePermissions('timekeeper', MODULE_KEYS), [A]);
  await make('noback', manager.filter((k) => k !== 'entry.backdate'), every);
  await makeUser('t_cal_owner', PW, 'company_owner', tenantId);
  await makeUser('t_cal_other', PW, 'company_owner', other.company.id);
  [hr, atA, officer, keeper, noBack, stranger, owner] = (await Promise.all(['hr', 'ata', 'officer', 'keeper', 'noback', 'other', 'owner'].map((u) => signIn(app, `t_cal_${u}`, PW)))).map(call) as [Client, Client, Client, Client, Client, Client, Client];
});
beforeEach(async () => {
  await admin.publicHoliday.deleteMany({ where: { tenantId } });
  await admin.attendanceStatus.deleteMany({ where: { tenantId } });
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
});
afterAll(async () => { await dropCompany('T_CAL'); await dropCompany('T_CAL2'); await admin.$disconnect(); });

describe('public holidays', () => {
  it('are added, changed and deleted, with a line in the log each time', async () => {
    const made = await add([eid(), eid({ name: 'Iqbal Day', from: day(20), to: day(20), staff: 'unpaid' })]);
    expect(made.status).toBe(201);
    const { rows } = (await hr.get('/holidays')).body.data;
    expect(rows).toMatchObject([{ name: 'Eid', nameUr: 'عید', from: day(10), to: day(12), place: 'Whole company', labor: 'rule', mayChange: true }, { name: 'Iqbal Day', staff: 'unpaid' }]);
    const id = made.body.data.ids[0];
    expect((await hr.put(`/holidays/${id}`, eid({ from: day(11), to: day(13) }))).status).toBe(200); // the moon came a day later
    expect((await hr.del(`/holidays/${id}`)).status).toBe(200);
    const logs = await admin.auditLog.findMany({ where: { tenantId, entity: 'public_holiday', recordId: id }, orderBy: { createdAt: 'asc' } });
    expect(logs.map((l) => l.action)).toEqual(['create', 'update', 'delete']);
    expect(logs[1]).toMatchObject({ before: { from: day(10) }, after: { from: day(11), for: 'Whole company' } });
  });

  it('one place has one holiday a day; a site may have its own on the same day; all or none are saved', async () => {
    expect((await add([eid()])).status).toBe(201);
    expect(message(await add([eid({ name: 'Other', from: day(30), to: day(30) }), eid({ name: 'Pakistan Day', from: day(12), to: day(12) })]))).toMatch(/Pakistan Day: Eid is already on .* Change that one instead/);
    expect((await hr.get('/holidays')).body.data.rows).toHaveLength(1);
    expect((await add([eid({ name: 'We work', scope: 'site', scopeId: A, labor: 'none', staff: 'none' })])).status).toBe(201);
    expect((await owner.del(`/projects/${P}`)).status).toBe(409);
    expect(message(await owner.del(`/sites/${A}`))).toContain('public holidays');
    const twice = await Promise.all([1, 2].map((n) => add([eid({ name: `Same ${n}`, from: day(40), to: day(40) })])));
    expect(twice.map((r) => r.status).sort()).toEqual([201, 400]);
  });

  it('asks for real dates and a holiday that somebody has', async () => {
    expect(message(await add([eid({ from: day(12), to: day(10) })]))).toContain('last day is before');
    expect(message(await add([eid({ to: day(60) })]))).toContain('at most 31 days');
    expect(message(await add([eid({ from: '2027-02-30', to: '2027-02-30' })]))).toContain('valid date');
    expect(message(await add([eid({ labor: 'none', staff: 'none' })]))).toContain('nobody has a holiday');
    expect((await add([])).status).toBe(400);
    expect((await add([eid({ name: ' ' })])).status).toBe(400);
  });

  it('changing needs the right at every place it counts for, and Back-dating for days gone by', async () => {
    expect((await add([eid()], atA)).status).toBe(403);
    expect((await add([eid({ scope: 'project', scopeId: P })], atA)).status).toBe(403);
    expect((await add([eid({ scope: 'site', scopeId: A })], atA)).status).toBe(201);
    for (const who of [officer, keeper]) expect((await add([eid({ scope: 'site', scopeId: A })], who)).status).toBe(403);
    const past = eid({ from: day(-3), to: day(-3) });
    expect(message(await add([past], noBack))).toContain('Back-dating');
    const id = (await add([past])).body.data.ids[0];
    expect((await noBack.del(`/holidays/${id}`)).status).toBe(403);
    expect((await noBack.put(`/holidays/${id}`, eid({ from: day(30), to: day(30) }))).status).toBe(403);
    expect((await noBack.get('/holidays')).body.data.rows.find((r: { id: string }) => r.id === id).mayChange).toBe(false);
  });

  it('a timekeeper reads those of their own site, and another company none', async () => {
    const [id] = (await add([eid(), eid({ scope: 'site', scopeId: A, name: 'Opening' })])).body.data.ids;
    expect((await keeper.get('/holidays')).body.data.rows).toHaveLength(2);
    expect((await stranger.get('/holidays')).body.data.rows).toEqual([]);
    expect((await stranger.del(`/holidays/${id}`)).status).toBe(404);
  });
});

describe('attendance statuses', () => {
  const list = async (by = hr) => (await by.get('/attendance-statuses')).body.data.rows as { id: string; code: string; name: string; meaning: string; category: string; isActive: boolean }[];
  const status = (more: object = {}) => ({ code: 'site', name: 'Other site duty', meaning: 'present', category: 'both', isActive: true, ...more });

  it('a company starts with one for each meaning, and keeps its own names when the seed runs again', async () => {
    expect((await list()).map((s) => s.code)).toEqual(['P', 'HD', 'A', 'PL', 'UL', 'ML', 'H']);
    const p = (await list())[0]!;
    expect((await hr.put(`/attendance-statuses/${p.id}`, { ...p, code: 'OK', name: 'At work' })).status).toBe(200);
    await admin.$transaction((tx) => provisionCompany(tx, tenantId));
    expect((await list()).map((s) => s.code)).toEqual(['OK', 'HD', 'A', 'PL', 'UL', 'ML', 'H']);
  });

  it('own ones can be added and deleted; marks and names are not used twice', async () => {
    const made = await hr.post('/attendance-statuses', status());
    expect(made.body.data).toMatchObject({ code: 'SITE', sort: 7 });
    expect(message(await hr.post('/attendance-statuses', status({ name: 'X' })))).toContain('mark SITE');
    expect(message(await hr.post('/attendance-statuses', status({ code: 'X', name: 'other SITE duty' })))).toContain('already a status called');
    expect((await hr.post('/attendance-statuses', status({ code: 'LONGER', name: 'X' }))).status).toBe(400);
    expect((await hr.post('/attendance-statuses', status({ code: 'X', name: 'X', meaning: 'bonus' }))).status).toBe(400);
    expect((await hr.del(`/attendance-statuses/${made.body.data.id}`)).status).toBe(200);
  });

  it('the meaning never changes, and no meaning is left without a status', async () => {
    const absent = (await list()).find((s) => s.code === 'A')!;
    const put = (more: object) => hr.put(`/attendance-statuses/${absent.id}`, { ...absent, ...more });
    expect(message(await put({ meaning: 'paid_leave' }))).toContain('meaning of a status cannot change');
    expect(message(await put({ isActive: false }))).toBe('No status for "Absent" would be left for labor. Add another one first.');
    expect(message(await put({ category: 'labor' }))).toContain('left for staff');
    expect(message(await hr.del(`/attendance-statuses/${absent.id}`))).toContain('would be left');
    await hr.post('/attendance-statuses', status({ code: 'AS', name: 'Absent, staff', meaning: 'absent', category: 'staff' }));
    expect((await put({ category: 'labor' })).status).toBe(200);
    expect((await list()).find((s) => s.code === 'A')).toMatchObject({ category: 'labor' });
  });

  it('only with the rules right at every site; a timekeeper reads them, another company has its own', async () => {
    for (const who of [atA, officer, keeper]) expect((await who.post('/attendance-statuses', status())).status).toBe(403);
    expect(await list(keeper)).toHaveLength(7);
    const id = (await list())[0]!.id;
    expect((await stranger.del(`/attendance-statuses/${id}`)).status).toBe(404);
    expect((await list(stranger)).some((s) => s.id === id)).toBe(false);
  });

  it('the search finds holidays and statuses', async () => {
    await add([eid()]);
    const hits = (await hr.get(`/search?q=${encodeURIComponent('عید')}`)).body.data as { type: string }[];
    expect(hits.map((h) => h.type)).toContain('holiday');
    expect(((await hr.get('/search?q=half')).body.data as { type: string }[]).map((h) => h.type)).toContain('attendance_status');
    expect(((await keeper.get('/search?q=half')).body.data as { type: string }[]).map((h) => h.type)).not.toContain('attendance_status');
  });
});
