import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, cleanRule, MODULE_KEYS, payPeriod, rolePermissions, ruleClashes, RULES, ruleCategories, ruleDef, ruleFor, startValue, todayIn, type DatedRule, type EmployeeCategory, type RuleValue } from '@wfp/shared';
import { createApp } from '../src/app';
import { loadRules } from '../src/services/rules';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// ---- Without a database: the list of rules, who wins, and pay periods ----

let seq = 0;
const dated = (key: string, value: RuleValue, more: Partial<DatedRule> = {}): DatedRule => ({ id: String(++seq), key, value, category: null, projectId: null, siteId: null, employeeId: null, from: '2026-01-01', to: null, ...more });

describe('the list of rules', () => {
  it('every starting value is a valid answer that reads well, and nothing contradicts anything at the start', () => {
    expect(new Set(RULES.map((r) => r.key)).size).toBe(RULES.length);
    for (const d of RULES) for (const c of ruleCategories(d)) {
      expect(cleanRule(d, startValue(d, c)), d.key).toEqual({ value: startValue(d, c) });
      expect(d.say(startValue(d, c)), d.key).toMatch(/^(?!.*(undefined|NaN|null)).{2,}$/);
      expect(ruleClashes([], { category: c }, '2026-12-20', d.key)).toEqual([]);
    }
  });
  it('every option of every list can be saved and reads well', () => {
    const fill: Record<string, unknown> = { number: 1, time: '10:00', date: '2026-12-07', days: [5], monthDays: '11, 1', yesno: true };
    for (const d of RULES) for (const f of d.fields.filter((x) => x.options || x.type === 'yesno')) for (const o of f.options?.map((x) => x.value) ?? [true, false]) {
      const raw = Object.fromEntries(d.fields.map((x) => [x.key, x.options ? x.options[0]!.value : fill[x.type]]));
      for (const [k, is] of Object.entries(f.when ?? {})) raw[k] = is[0];
      const r = cleanRule(d, { ...raw, [f.key]: o });
      expect(r.error, `${d.key} ${f.key}=${o}`).toBeUndefined();
      expect(r.value![f.key]).toBe(o);
      expect(d.say(r.value!), `${d.key} ${f.key}=${o}`).toMatch(/^(?!.*(undefined|NaN|null)).{1,}$/);
    }
  });
  it('wrong answers are refused, and answers nobody asked for are dropped', () => {
    const say = (key: string, raw: object) => { const r = cleanRule(ruleDef(key)!, raw as Record<string, unknown>); return r.error ?? r.value; };
    expect(say('overtime.rate', { how: 'fixed' })).toBe('Amount per hour: enter a number.');
    expect(say('overtime.rate', { how: 'wage', amount: 300 })).toEqual({ how: 'wage' });
    expect(say('leave.unused', { how: 'expires', limited: true, most: 5 })).toEqual({ how: 'expires' });
    expect(say('week.holidays', { days: [0, 1, 2, 3, 4, 5, 6] })).toContain('at least one working day');
    expect(say('week.holidays', { days: [] })).toEqual({ days: [] });
    expect(say('hours.standard', { hours: 25 })).toContain('from 1 to 24');
    expect(say('hours.standard', { hours: 7.333 })).toContain('at most 2 decimals');
    expect(say('labor.schedule', { how: 'own', days: '21, 1, 11' })).toEqual({ how: 'own', days: [1, 11, 21] });
    expect(say('labor.schedule', { how: 'own', days: '1, 31' })).toContain('days from 1 to 28');
    expect(say('attendance.deadline', { days: 1, time: '25:00' })).toContain('like 12:00');
  });
});

describe('who wins', () => {
  const who = { category: 'labor' as const, siteId: 's', projectId: 'p', employeeId: 'e' };
  const steps: [Partial<DatedRule>, number][] = [[{}, 1], [{ category: 'labor' }, 2], [{ projectId: 'p' }, 3], [{ projectId: 'p', category: 'labor' }, 4], [{ siteId: 's' }, 5], [{ siteId: 's', category: 'labor' }, 6], [{ employeeId: 'e' }, 7]];
  const at = (rows: DatedRule[], date = '2026-12-20', w: object = {}) => ruleFor(rows, 'hours.standard', { ...who, ...w }, date);

  it('person, site, project, labor or staff, company, starting value', () => {
    expect(at([])).toEqual({ value: { hours: 8 }, rule: null });
    const rows: DatedRule[] = [];
    for (const [more, hours] of steps) { rows.unshift(dated('hours.standard', { hours }, more)); expect(at(rows).value.hours).toBe(hours); expect(at([...rows].reverse()).value.hours).toBe(hours); }
    expect(at(rows, undefined, { employeeId: 'x' }).value.hours).toBe(6);
    expect(at(rows, undefined, { employeeId: 'x', siteId: 'y' }).value.hours).toBe(4);
    expect(at(rows, undefined, { employeeId: 'x', siteId: 'y', projectId: null }).value.hours).toBe(2);
    expect(at(rows, undefined, { employeeId: 'x', category: 'staff' }).value.hours).toBe(5);
  });
  it('counts from its first to its last day, both included', () => {
    const rows = [dated('hours.standard', { hours: 8 }, { to: '2026-02-09' }), dated('hours.standard', { hours: 6 }, { from: '2026-02-10', to: '2026-03-11' })];
    expect(['2025-12-31', '2026-02-09', '2026-02-10', '2026-03-11', '2026-03-12'].map((d) => at(rows, d).value.hours)).toEqual([8, 8, 6, 6, 8]);
  });
});

describe('pay periods', () => {
  const span = (s: RuleValue, d: string) => { const p = payPeriod(s, d); return `${p.from} ${p.to}`; };
  it('follow every schedule', () => {
    const halves = { how: 'halves', firstEnds: 15 };
    expect(span(halves, '2026-02-15')).toBe('2026-02-01 2026-02-15');
    expect(span(halves, '2026-02-16')).toBe('2026-02-16 2026-02-28');
    expect(span(halves, '2028-02-29')).toBe('2028-02-16 2028-02-29');
    expect(span({ how: 'monthly', startDay: 21 }, '2026-01-05')).toBe('2025-12-21 2026-01-20');
    expect(span({ startDay: 1 }, '2026-12-31')).toBe('2026-12-01 2026-12-31');
    expect(span({ how: 'own', days: [5, 20] }, '2026-03-02')).toBe('2026-02-20 2026-03-04');
    expect(span({ how: 'weekly', weekday: '1' }, '2026-12-20')).toBe('2026-12-14 2026-12-20'); // a Sunday
    expect(span({ how: 'twoweeks', anchor: '2026-12-07' }, '2026-12-06')).toBe('2026-11-23 2026-12-06');
  });
  it('never overlap and leave no gap, for three years of days', () => {
    for (const s of [{ how: 'halves', firstEnds: 27 }, { how: 'weekly', weekday: '6' }, { how: 'twoweeks', anchor: '2026-06-03' }, { how: 'monthly', startDay: 28 }, { how: 'own', days: [1, 11, 21] }, { startDay: 1 }] as RuleValue[]) {
      for (let p = payPeriod(s, '2026-01-01'); p.from < '2029-01-01';) {
        for (let d = p.from; d <= p.to; d = addDays(d, 1)) if (span(s, d) !== `${p.from} ${p.to}`) throw new Error(`${JSON.stringify(s)} ${d}`);
        const next = payPeriod(s, addDays(p.to, 1));
        expect(next.from).toBe(addDays(p.to, 1));
        p = next;
      }
    }
  });
});

// ---- On the server ----

const app = createApp();
const PW = 'Ru#12345';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
  del: (p: string) => request(app).delete(`/api/v1${p}`).set('Authorization', auth),
});
type Client = ReturnType<typeof call>;
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);
const message = (r: request.Response) => r.body.error?.message as string;
let tenantId = '', A = '', B = '', office = '', P = '', worker = '', clerk = '';
let hr: Client, atA: Client, officer: Client, keeper: Client, noBack: Client, owner: Client, stranger: Client;

const rule = (more: object = {}) => ({ key: 'hours.standard', scope: 'company', value: { hours: 9 }, from: day(10), reason: 'Longer days', ...more });
const set = async (more: object = {}, by = hr) => { const r = await by.post('/rules', rule(more)); if (r.status !== 201) throw new Error(message(r)); return r.body.data.id as string; };
const refused = async (more: object, by = hr) => message(await by.post('/rules', rule(more)));
const hoursOn = async (n: number, who: object = {}) => ruleFor(await admin.$transaction((tx) => tx.rule.findMany({ where: { tenantId, status: 'active' } })).then((r) => r.map((x) => ({ ...x, value: x.value as RuleValue, category: x.category as EmployeeCategory | null, from: x.fromDate.toISOString().slice(0, 10), to: x.toDate?.toISOString().slice(0, 10) ?? null }))), 'hours.standard', { category: 'labor', ...who }, day(n)).value.hours;

beforeAll(async () => {
  const co = await makeCompany('T_RUL', MODULE_KEYS), other = await makeCompany('T_RUL2', MODULE_KEYS);
  tenantId = co.company.id; office = co.site.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  P = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Tower', statusId } })).id;
  const site = async (code: string) => (await admin.site.create({ data: { tenantId, code, name: `Site ${code}`, projectId: P } })).id;
  A = await site('AA'); B = await site('BB');
  const designation = async (code: string) => (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code } })).id;
  const person = async (number: string, category: string, code: string) => (await admin.employee.create({ data: {
    tenantId, number, category, name: `Person ${number}`, designationId: await designation(code), joiningDate: new Date(day(-40)), assignments: { create: [{ siteId: A, fromDate: new Date(day(-40)) }] },
  } })).id;
  worker = await person('L-1', 'labor', 'MASON'); clerk = await person('S-1', 'staff', 'ENGINEER');
  const make = async (id: string, permissions: string[], sites: string[]) => {
    const u = await makeUser(`t_rul_${id}`, PW, 'user', tenantId);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions } });
  };
  const manager = rolePermissions('hr-manager', MODULE_KEYS);
  await make('hr', manager, [office, A, B]);
  await make('ata', manager, [A]);
  await make('officer', rolePermissions('hr-officer', MODULE_KEYS), [office, A, B]);
  await make('keeper', rolePermissions('timekeeper', MODULE_KEYS), [A]);
  await make('noback', manager.filter((k) => k !== 'entry.backdate'), [office, A, B]);
  await makeUser('t_rul_owner', PW, 'company_owner', tenantId);
  await makeUser('t_rul_other', PW, 'company_owner', other.company.id);
  [hr, atA, officer, keeper, noBack, owner, stranger] = (await Promise.all(['hr', 'ata', 'officer', 'keeper', 'noback', 'owner', 'other'].map((u) => signIn(app, `t_rul_${u}`, PW)))).map(call) as [Client, Client, Client, Client, Client, Client, Client];
});
beforeEach(() => admin.rule.deleteMany({ where: { tenantId } }));
afterAll(async () => { await dropCompany('T_RUL'); await dropCompany('T_RUL2'); await admin.$disconnect(); });

describe('changing a rule', () => {
  it('a new value ends the old one the day before, and the old one stays in the history', async () => {
    await set({ value: { hours: 9 }, from: day(0) });
    await set({ value: { hours: 10 }, from: day(10), reason: 'Summer' });
    expect([await hoursOn(-1), await hoursOn(0), await hoursOn(9), await hoursOn(10), await hoursOn(400)]).toEqual([8, 9, 9, 10, 10]);
    const { rows } = (await hr.get('/rules')).body.data;
    expect(rows).toMatchObject([{ value: { hours: 10 }, before: { hours: 9 }, from: day(10), to: null, by: 'Test t_rul_hr', reason: 'Summer', place: 'Whole company' }, { value: { hours: 9 }, before: { hours: 8 }, from: day(0), to: day(9) }]);
    const log = await admin.auditLog.findFirstOrThrow({ where: { tenantId, entity: 'rule' }, orderBy: { createdAt: 'desc' } });
    expect(log).toMatchObject({ action: 'create', before: { value: '9 hours' }, after: { value: '10 hours', reason: 'Summer', rule: 'How long is a full working day?' } });
  });

  it('the history keeps what counted before, wherever that came from', async () => {
    const before = async (id: string) => (await hr.get('/rules')).body.data.rows.find((r: { id: string }) => r.id === id).before;
    await set({ scope: 'project', scopeId: P, value: { hours: 7 }, from: day(0) });
    expect(await before(await set({ scope: 'site', scopeId: A, value: { hours: 10 }, from: day(0) }))).toEqual({ hours: 7 });
    expect(await before(await set({ scope: 'employee', scopeId: worker, value: { hours: 11 }, from: day(0) }))).toEqual({ hours: 10 });
    // Labor and staff had different values, and one for everybody takes the place of both.
    const id = await set({ key: 'leave.monthly', value: { days: 2 } });
    expect(await before(id)).toEqual({ labor: { days: 0 }, staff: { days: 4 } });
    const log = await admin.auditLog.findFirstOrThrow({ where: { tenantId, entity: 'rule', recordId: id } });
    expect(log.before).toEqual({ value: 'Labor: None. Staff: 4 days' });
  });

  it('the search finds a rule by its words, for those who may see the rules', async () => {
    const find = async (by: Client) => (await by.get('/search?q=salary divided')).body.data.map((h: { link: string }) => h.link);
    expect(await find(hr)).toContain('/rules/staff.divisor');
    expect(await find(keeper)).not.toContain('/rules/staff.divisor');
  });

  it('a temporary value gives way to the old one again, also when it ends early', async () => {
    await set({ value: { hours: 9 }, from: day(0) });
    const ramadan = await set({ value: { hours: 6 }, from: day(10), to: day(39), reason: 'Ramadan' });
    expect([await hoursOn(9), await hoursOn(10), await hoursOn(39), await hoursOn(40)]).toEqual([9, 6, 6, 9]);
    expect((await hr.post(`/rules/${ramadan}/end`, { lastDay: day(20), reason: 'Eid is earlier' })).status).toBe(200);
    expect([await hoursOn(20), await hoursOn(21), await hoursOn(40)]).toEqual([6, 9, 9]);
    expect((await hr.del(`/rules/${ramadan}`)).status).toBe(200);
    expect([await hoursOn(9), await hoursOn(15), await hoursOn(30), await hoursOn(400)]).toEqual([9, 9, 9, 9]);
  });

  it('a planned change is kept when an earlier one is added, and can be taken back', async () => {
    const later = await set({ value: { hours: 10 }, from: day(60) });
    await set({ value: { hours: 9 }, from: day(10) });
    expect([await hoursOn(59), await hoursOn(60)]).toEqual([9, 10]);
    expect(await refused({ value: { hours: 7 }, from: day(20), to: day(70) })).toContain('Another change is planned');
    expect((await hr.del(`/rules/${later}`)).status).toBe(200);
    expect([await hoursOn(10), await hoursOn(59), await hoursOn(60)]).toEqual([9, 9, 8]); // nothing was cut by it, so nothing is made longer
  });

  it('a change on the same day takes the place of the first one; removing it brings that back', async () => {
    const one = await set({ value: { hours: 9 } });
    const two = await set({ value: { hours: 10 } });
    expect(await hoursOn(10)).toBe(10);
    expect(message(await hr.del(`/rules/${one}`))).toContain('does not count any more');
    await hr.del(`/rules/${two}`);
    expect(await hoursOn(10)).toBe(9);
    expect(await refused({ value: { hours: 9 } })).toBe('This is already the rule for those days.');
  });

  it('a change that a later one follows cannot be removed, and a started one only ends', async () => {
    const one = await set({ value: { hours: 9 } });
    await set({ value: { hours: 10 }, from: day(20) });
    expect(message(await hr.del(`/rules/${one}`))).toContain('Remove that one first');
    const now = await set({ key: 'overtime.most', value: { limited: false }, from: day(0) });
    expect(message(await hr.del(`/rules/${now}`))).toContain('has started');
    expect((await hr.post(`/rules/${now}/end`, { lastDay: day(5), reason: 'Back to normal' })).status).toBe(200);
    expect(message(await hr.post(`/rules/${now}/end`, { lastDay: day(9), reason: 'x' }))).toContain('already ends');
  });

  it('asks for a reason, real dates and a sensible answer', async () => {
    expect((await hr.post('/rules', rule({ reason: ' ' }))).status).toBe(400);
    expect(await refused({ from: '2026-02-31' })).toContain('valid date');
    expect(await refused({ to: day(5) })).toContain('before the first day');
    expect(await refused({ value: { hours: 'x' } })).toBe('Hours: enter a number.');
    expect(await refused({ key: 'nope' })).toBe('Unknown rule.');
    expect(await refused({ key: 'payroll.steps', scope: 'site', scopeId: A, value: { how: 'approve' } })).toContain('same for the whole company');
    expect(await refused({ key: 'attendance.lock', scope: 'employee', scopeId: worker, value: { when: 'submit' } })).toContain('one person');
    expect(await refused({ key: 'staff.divisor', scope: 'employee', scopeId: worker, value: { how: 'calendar' } })).toBe('This rule is only for staff.');
  });

  it('two people saving together never leave two values for one day', async () => {
    const all = await Promise.all([9, 10, 11, 12].map((hours) => hr.post('/rules', rule({ value: { hours } }))));
    expect(all.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect(await admin.rule.count({ where: { tenantId, status: 'active' } })).toBe(1);
    const r = await admin.rule.findFirstOrThrow({ where: { tenantId, status: 'active' } });
    const { id: _, ...copy } = r;
    await expect(admin.rule.create({ data: { ...copy, value: {}, before: {} } })).rejects.toThrow(/rules_no_overlap/);
  });

  it('the server reads the same answer the screen shows', async () => {
    await set({ scope: 'site', scopeId: A, category: 'labor', value: { hours: 7 }, from: day(0) });
    const rows = await admin.$transaction((tx) => loadRules(tx, ['hours.standard']));
    expect(ruleFor(rows, 'hours.standard', { category: 'labor', siteId: A, projectId: P }, day(0))).toMatchObject({ value: { hours: 7 }, rule: { siteId: A } });
  });
});

describe('rules that contradict each other', () => {
  it('are refused where they meet, also later and at one site only', async () => {
    expect(await refused({ value: { hours: 21 } })).toContain('For the whole company, labor, from');
    await set({ key: 'overtime.most', scope: 'site', scopeId: A, value: { limited: true, hours: 10 }, from: day(30) });
    expect(await refused({ value: { hours: 15 } })).toContain('At Site AA, labor');
    expect(await refused({ value: { hours: 15 }, to: day(29) })).toBeUndefined(); // over before the two meet
    await set({ key: 'overtime.paid', scope: 'employee', scopeId: worker, value: { yes: false }, from: day(50) });
    expect(await refused({ key: 'labor.holidayWork', value: { how: 'overtime' }, from: day(0) })).toContain('For Person L-1 (L-1), labor');
    expect(await refused({ key: 'leave.extra', category: 'labor', value: { how: 'next' } })).toContain('no paid leave');
    expect(await refused({ key: 'leave.extra', category: 'staff', value: { how: 'next' } })).toBeUndefined();
    expect(await refused({ key: 'medical.usesLeave', value: { how: 'after' } })).toContain('no number of days');
  });
  it('ending a rule is checked the same way', async () => {
    const paid = await set({ key: 'leave.monthly', category: 'labor', value: { days: 1 }, from: day(0) });
    await set({ key: 'leave.extra', category: 'labor', value: { how: 'next' }, from: day(0) });
    expect(message(await hr.post(`/rules/${paid}/end`, { lastDay: day(5), reason: 'x' }))).toContain('no paid leave');
    expect((await admin.rule.findUniqueOrThrow({ where: { id: paid } })).toDate).toBeNull();
  });
  it('a pay schedule starts on the first day of a period', async () => {
    const weekly = { key: 'labor.schedule', value: { how: 'weekly', weekday: '1' } };
    expect(await refused({ ...weekly, from: '2027-03-10' })).toBe('10/03/2027 is in the middle of a pay period. Start on 01/03/2027 or 16/03/2027.');
    expect(await refused({ ...weekly, from: '2027-03-16', to: '2027-05-01' })).toContain('no last day');
    const id = await set({ ...weekly, from: '2027-03-16' });
    expect(message(await hr.post(`/rules/${id}/end`, { lastDay: '2027-04-01', reason: 'x' }))).toContain('counts until it is changed');
    expect(await refused({ key: 'labor.schedule', value: { how: 'monthly', startDay: 1 }, from: '2027-04-01' })).toContain('middle of a pay period'); // a Thursday
    await set({ key: 'labor.schedule', value: { how: 'monthly', startDay: 1 }, from: '2027-03-29' });
  });
});

describe('who may change what', () => {
  it('a company rule needs the right at every site; a project rule at all its sites', async () => {
    expect((await atA.post('/rules', rule())).status).toBe(403);
    expect((await atA.post('/rules', rule({ scope: 'project', scopeId: P }))).status).toBe(403);
    expect((await atA.post('/rules', rule({ scope: 'site', scopeId: A }))).status).toBe(201);
    expect((await atA.post('/rules', rule({ scope: 'site', scopeId: B }))).status).toBe(400); // not a site they see
    expect((await atA.post('/rules', rule({ scope: 'employee', scopeId: clerk }))).status).toBe(201);
    expect((await owner.post('/rules', rule())).status).toBe(201);
    const list = (await atA.get('/rules')).body.data;
    expect(list).toMatchObject({ mayChangeCompany: false, projects: [{ id: P, mayChange: false }], sites: [{ id: A, mayChange: true }] });
    expect(list.rows.map((r: { scope: string; mayChange: boolean }) => [r.scope, r.mayChange]).sort()).toEqual([['company', false], ['employee', true], ['site', true]]);
    const company = list.rows.find((r: { scope: string }) => r.scope === 'company').id;
    expect((await atA.del(`/rules/${company}`)).status).toBe(403);
  });
  it('an HR officer reads the rules and changes none; a timekeeper and another company see nothing', async () => {
    const id = await set();
    expect((await officer.get('/rules')).body.data.rows).toHaveLength(1);
    expect((await officer.post('/rules', rule({ from: day(20) }))).status).toBe(403);
    expect((await keeper.get('/rules')).status).toBe(403);
    expect((await keeper.post('/rules', rule())).status).toBe(403);
    expect((await stranger.get('/rules')).body.data.rows).toEqual([]);
    expect((await stranger.del(`/rules/${id}`)).status).toBe(404);
    expect((await stranger.post('/rules', rule({ scope: 'site', scopeId: A }))).status).toBe(400);
  });
  it('days before today need Back-dating', async () => {
    expect(await refused({ from: day(-3) }, noBack)).toContain('Back-dating');
    expect((await noBack.post('/rules', rule({ from: day(0) }))).status).toBe(201);
    expect((await hr.post('/rules', rule({ value: { hours: 10 }, from: day(-3) }))).status).toBe(201);
    expect(await hoursOn(-3)).toBe(10);
  });
  it('a site, project or person with rules is not lost by accident', async () => {
    await set({ scope: 'project', scopeId: P });
    expect((await owner.del(`/projects/${P}`)).status).toBe(409);
    const empty = await admin.site.create({ data: { tenantId, code: 'ZZ', name: 'Empty', projectId: P } });
    await admin.rule.create({ data: { tenantId, key: 'hours.standard', siteId: empty.id, value: { hours: 7 }, before: { hours: 8 }, fromDate: new Date(day(0)), status: 'active', reason: 'x', createdBy: 'x', createdById: empty.id } });
    expect(message(await owner.del(`/sites/${empty.id}`))).toContain('HR rules of its own');
    await admin.rule.deleteMany({ where: { siteId: empty.id } });
    await admin.site.delete({ where: { id: empty.id } });
  });
});
