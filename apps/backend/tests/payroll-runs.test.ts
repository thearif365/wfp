import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MODULE_KEYS, rolePermissions, type PayrollItemDetail, type PayrollRunDetail, type PayrollRunPage } from '@wfp/shared';
import { createApp } from '../src/app';
import { insertRows } from '../src/db/bulk';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// Labor payroll runs on the real database: who is in which run, the days copied, problems that hold it up, nobody paid twice,
// and who may see or make one. The sums themselves are in payroll-calc.test.ts.
const app = createApp();
const PW = 'Pr#12345';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
  del: (p: string) => request(app).delete(`/api/v1${p}`).set('Authorization', auth),
});
type Client = ReturnType<typeof call>;
const message = (r: request.Response) => r.body.error?.message as string;

let tenantId = '', A = '', B = '', projectId = '', mason = '', userId = '';
let hr: Client, officer: Client, keeper: Client, hrB: Client, boss: Client, stranger: Client;
const S: Record<string, string> = {};
let n = 0;

async function person(siteId = A, more: { from?: string; moveTo?: string; moveOn?: string; wage?: number } = {}) {
  n += 1;
  const assignments = more.moveTo
    ? [{ siteId, fromDate: new Date('2026-01-01'), toDate: new Date(`${addDay(more.moveOn!, -1)}T00:00:00Z`) }, { siteId: more.moveTo, fromDate: new Date(`${more.moveOn}T00:00:00Z`) }]
    : [{ siteId, fromDate: new Date(`${more.from ?? '2026-01-01'}T00:00:00Z`) }];
  return (await admin.employee.create({ data: {
    tenantId, number: `W-${String(n).padStart(3, '0')}`, category: 'labor', name: `Worker ${n}`, designationId: mason, joiningDate: new Date(`${more.from ?? '2026-01-01'}T00:00:00Z`),
    assignments: { create: assignments }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: more.wage ?? 1500, setBy: 'Test' }] },
  } })).id;
}
function addDay(d: string, by: number) { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + by); return x.toISOString().slice(0, 10); }
/** 1 to 15 March 2026; Sundays (1, 8, 15) are the weekly holiday, unpaid to labor by default. */
const WORKDAYS = Array.from({ length: 15 }, (_, i) => addDay('2026-03-01', i)).filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0);

async function mark(employeeId: string, siteId: string, date: string, code = 'P', more: { overtime?: number; overtimeStatus?: string; draft?: boolean } = {}) {
  const at = new Date(`${date}T18:00:00Z`);
  const where = { tenantId_siteId_date_category: { tenantId, siteId, date: new Date(`${date}T00:00:00Z`), category: 'labor' } };
  const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: {
    tenantId, siteId, date: new Date(`${date}T00:00:00Z`), category: 'labor', ...(more.draft ? {} : { status: 'submitted', submittedBy: 'Keeper', submittedById: userId, submittedAt: at, lockedAt: at }),
  } });
  await admin.attendanceEntry.create({ data: {
    tenantId, dayId: day.id, date: day.date, employeeId, statusId: S[code]!, hours: code === 'P' ? 8 : 0, overtime: more.overtime ?? 0, overtimeStatus: more.overtimeStatus ?? 'none',
  } });
}
const fullFortnight = async (id: string, siteId = A) => { for (const d of WORKDAYS) await mark(id, siteId, d); };
const make = (c: Client, more: object = {}) => c.post('/payroll/runs', { category: 'labor', date: '2026-03-10', scope: 'site', siteId: A, ...more });
const detail = (r: request.Response) => r.body.data as PayrollRunDetail;

beforeAll(async () => {
  const co = await makeCompany('T_PRUN', MODULE_KEYS), foreign = await makeCompany('T_PRUN2', MODULE_KEYS);
  tenantId = co.company.id;
  for (const c of [co, foreign]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  projectId = (await admin.project.create({ data: { tenantId, code: 'RAVI', name: 'Ravi Bridge', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  const user = async (id: string, role: string, sites: string[], tenant = tenantId) => {
    const u = await makeUser(`t_prun_${id}`, PW, 'user', tenant);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId: tenant, userId: u.id, siteId, permissions: rolePermissions(role, MODULE_KEYS) } });
    return u.id;
  };
  userId = await user('hr', 'hr-manager', [A, B, co.site.id]);
  await user('officer', 'hr-officer', [A]);
  await user('keeper', 'timekeeper', [A]);
  await user('hrb', 'hr-officer', [B]);
  await user('boss', 'management', [A, B]);
  await user('stranger', 'hr-manager', [foreign.site.id], foreign.company.id);
  const all = await Promise.all(['hr', 'officer', 'keeper', 'hrb', 'boss', 'stranger'].map((u) => signIn(app, `t_prun_${u}`, PW)));
  [hr, officer, keeper, hrB, boss, stranger] = all.map(call) as [Client, Client, Client, Client, Client, Client];
});
beforeEach(async () => {
  n = 0;
  await admin.payrollRun.deleteMany({ where: { tenantId } });
  await admin.rule.deleteMany({ where: { tenantId, key: 'payroll.drafts' } });
  await admin.payComponent.deleteMany({ where: { tenantId } });
  await admin.attendanceDay.deleteMany({ where: { tenantId } });
  await admin.employee.deleteMany({ where: { tenantId } });
});
afterAll(async () => { await dropCompany('T_PRUN'); await dropCompany('T_PRUN2'); await admin.$disconnect(); });

describe('pay periods', () => {
  it('come from the labor pay schedule: 16 to 31 March, with the one before', async () => {
    expect((await hr.get('/payroll/period?category=labor&date=2026-03-20')).body.data).toMatchObject({ from: '2026-03-16', to: '2026-03-31', previous: { from: '2026-03-01', to: '2026-03-15' } });
  });
});

describe('a payroll for a site', () => {
  it('pays everybody of the site for the period, line by line, and keeps a copy of the days and the rules', async () => {
    const w = await person();
    await fullFortnight(w);
    await admin.attendanceEntry.updateMany({ where: { employeeId: w, date: new Date('2026-03-02') }, data: { overtime: 2, overtimeStatus: 'approved' } });
    await person(B);
    const r = await make(hr);
    expect(r.status).toBe(201);
    const run = detail(r);
    expect(run).toMatchObject({ number: expect.stringMatching(/^LP-S01-\d{2}-\d{5}$/), from: '2026-03-01', to: '2026-03-15', status: 'calculated', people: 1, blocking: 0, mayCalculate: true });
    // 12 days × 1,500 + 2 × 281.25 = 18,562.50, rounded to the nearest rupee.
    expect(run.items).toEqual([expect.objectContaining({ daysPaid: 12, overtimeHours: 2, basic: 18000, overtime: 562.5, gross: 18562.5, rounding: 0.5, net: 18563 })]);
    expect(run).toMatchObject({ gross: 18562.5, net: 18563 });
    const item = (await hr.get(`/payroll/runs/${run.id}/items/${run.items[0]!.id}`)).body.data as PayrollItemDetail;
    expect(item.days).toHaveLength(15);
    expect(item.days.filter((d) => d.dayKind === 'weekly').map((d) => d.date)).toEqual(['2026-03-01', '2026-03-08', '2026-03-15']);
    expect(item.lines.map((l) => [l.code, l.quantity, l.rate, l.amount])).toEqual([['days', 12, 1500, 18000], ['overtime', 2, 281.25, 562.5], ['rounding', null, null, 0.5]]);
    const copy = await admin.payrollSnapshot.findFirstOrThrow({ where: { runId: run.id } });
    expect((copy.rules as { key: string; scope: string }[]).find((x) => x.key === 'overtime.multiplier')).toMatchObject({ scope: 'starting value' });
    expect(await admin.auditLog.count({ where: { tenantId, entity: 'payroll', recordId: run.id, action: 'create' } })).toBe(1);
  });

  it('a working day with nothing entered, or a draft (payroll.drafts: wait), holds it up; other options count or leave it out', async () => {
    const w = await person();
    for (const d of WORKDAYS.slice(0, -2)) await mark(w, A, d);
    await mark(w, A, WORKDAYS.at(-2)!, 'P', { draft: true });
    let run = detail(await make(hr));
    expect(run.blocking).toBe(2);
    expect(run.problems.map((p) => [p.kind, p.date])).toEqual([['draft', '2026-03-13'], ['missing', '2026-03-14']]);
    expect(run.net).toBe(16500);

    await admin.rule.create({ data: { tenantId, key: 'payroll.drafts', value: { how: 'leave' }, before: { how: 'wait' }, fromDate: new Date('2026-01-01'), status: 'active', reason: 'Test', createdBy: 'Test', createdById: userId } });
    run = detail(await hr.post(`/payroll/runs/${run.id}/calculate`));
    expect(run.problems.map((p) => p.kind)).toEqual(['missing']);
    expect(run.net).toBe(15000);
    const item = (await hr.get(`/payroll/runs/${run.id}/items/${run.items[0]!.id}`)).body.data as PayrollItemDetail;
    expect(item.days.find((d) => d.date === '2026-03-13')).toMatchObject({ state: 'left', pay: 0 });
  });

  it('calculated again after a change; the same site and period twice is refused; it can be deleted before approval', async () => {
    const w = await person();
    await fullFortnight(w);
    const run = detail(await make(hr));
    expect(message(await make(hr))).toBe(`There is already payroll ${run.number} for this site and period. Open it, or calculate it again.`);
    const food = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'pay_item', code: 'FOOD' } });
    await admin.payComponent.create({ data: { tenantId, employeeId: w, itemId: food.id, basis: 'day', amount: 100, fromDate: new Date('2026-01-01'), setBy: 'Test', setById: userId } });
    const again = detail(await hr.post(`/payroll/runs/${run.id}/calculate`));
    expect(again.items[0]).toMatchObject({ allowances: 1200, net: 19200 });
    expect((await hr.del(`/payroll/runs/${run.id}`)).status).toBe(200);
    expect((await hr.get(`/payroll/runs/${run.id}`)).status).toBe(404);
  });

  it('a period that has not started cannot be paid', async () => {
    expect(message(await make(hr, { date: '2027-06-01' }))).toBe('This pay period has not started yet.');
  });
});

describe('nobody is paid twice; a moved worker is paid where they were on their last day', () => {
  it('moved from Canal Road to Mall Road on 9 March: paid in Mall Road\'s payroll, each day at its own site', async () => {
    const w = await person(A, { moveTo: B, moveOn: '2026-03-09' });
    for (const d of WORKDAYS) await mark(w, d < '2026-03-09' ? A : B, d);
    expect(detail(await make(hr)).people).toBe(0);
    const runB = detail(await make(hr, { siteId: B }));
    expect(runB.items).toEqual([expect.objectContaining({ daysPaid: 12, net: 18000, site: 'Mall Road' })]);
    const item = (await hr.get(`/payroll/runs/${runB.id}/items/${runB.items[0]!.id}`)).body.data as PayrollItemDetail;
    expect(item.days.find((d) => d.date === '2026-03-02')!.site).toBe('Canal Road');
    expect(item.days.find((d) => d.date === '2026-03-10')!.site).toBe('Mall Road');

    // A payroll for the whole project leaves them out: they are in Mall Road's already.
    const project = detail(await make(hr, { scope: 'project', siteId: null, projectId }));
    expect(project.number).toMatch(/^LP-RAVI-\d{2}-\d{5}$/);
    expect(project.people).toBe(0);
    expect(project.problems).toEqual([expect.objectContaining({ kind: 'elsewhere', text: `Already in payroll ${runB.number} for these days: left out here.` })]);
  });

  it('the database itself refuses a second active item for the same days', async () => {
    const w = await person();
    await fullFortnight(w);
    const run = detail(await make(hr));
    const item = await admin.payrollItem.findFirstOrThrow({ where: { runId: run.id } });
    const copy = { tenantId, runId: run.id, employeeId: w, siteId: A, periodFrom: new Date('2026-03-10'), periodTo: new Date('2026-03-20'), employeeNumber: 'x', employeeName: 'x', designation: 'x', siteName: 'x' };
    await expect(admin.payrollItem.create({ data: copy })).rejects.toThrow(/payroll_items_once/);
    // The way calculate writes items (insertRows) gets the same refusal, by name, so it can say it in plain words.
    const row = { tenant_id: tenantId, run_id: run.id, employee_id: w, site_id: A, period_from: '2026-03-10', period_to: '2026-03-20', employee_number: 'x', employee_name: 'x', designation: 'x', site_name: 'x' };
    await expect(admin.$transaction((tx) => insertRows(tx, 'payroll_items', [row]))).rejects.toThrow(/payroll_items_once/);
    await admin.payrollItem.update({ where: { id: item.id }, data: { active: false } });
    await expect(admin.payrollItem.create({ data: copy })).resolves.toBeTruthy();
  });
});

describe('who may see and make payroll', () => {
  it('management sees it; the timekeeper does not; other sites and companies find nothing', async () => {
    const w = await person();
    await fullFortnight(w);
    const run = detail(await make(hr));
    expect((await boss.get(`/payroll/runs/${run.id}`)).body.data).toMatchObject({ mayCalculate: false, mayDelete: false });
    expect((await make(boss, { siteId: B })).status).toBe(403);
    expect((await keeper.get('/payroll/runs?category=labor')).status).toBe(403);
    expect((await hrB.get(`/payroll/runs/${run.id}`)).status).toBe(404);
    expect(((await hrB.get('/payroll/runs?category=labor')).body.data as PayrollRunPage).rows).toEqual([]);
    expect((await stranger.get(`/payroll/runs/${run.id}`)).status).toBe(404);
    expect(((await officer.get('/payroll/runs?category=labor')).body.data as PayrollRunPage).rows.map((r) => r.number)).toEqual([run.number]);
    // The search box finds it by number, only for whoever may see it
    const found = async (c: Client) => ((await c.get(`/search?q=${encodeURIComponent(run.number)}`)).body.data as { type: string; id: string; link: string }[]).filter((h) => h.type === 'payroll');
    expect(await found(boss)).toEqual([expect.objectContaining({ id: run.id, link: `/payroll/labor/${run.id}` })]);
    expect(await found(hrB)).toEqual([]);
    expect(await found(keeper)).toEqual([]);
  });

  it('a payroll for the whole company needs payroll at every site; a project one at every site of the project', async () => {
    expect(message(await make(officer, { scope: 'company', siteId: null }))).toBe('A payroll for the whole company needs the right to make payroll at every site.');
    expect((await make(hrB, { siteId: A })).status).toBe(404);
    expect((await make(officer, { scope: 'project', siteId: null, projectId })).status).toBe(403);
    const company = detail(await make(hr, { scope: 'company', siteId: null }));
    expect(company.number).toMatch(/^LP-ALL-\d{2}-\d{5}$/);
  });
});
