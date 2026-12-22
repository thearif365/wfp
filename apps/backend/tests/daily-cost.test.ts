import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, rolePermissions, type DailyCost } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// The daily cost estimate (Phase 9): what payroll would pay for each day, at the site worked, with the rules cost.days and
// cost.overtime; staff at salary ÷ divisor; only the sites the reader may see.
const app = createApp();
const PW = 'Pa#12345';
let tenantId = '', A = '', B = '', worker = '', clerk = '', other = '';
const S: Record<string, string> = {};
let hr: ReturnType<typeof call>, boss: ReturnType<typeof call>;
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
});
const data = <T>(r: request.Response) => { if (r.status >= 300) throw new Error(`${r.status}: ${r.body.error?.message}`); return r.body.data as T; };
let n = 0;

async function person(category: 'labor' | 'staff', siteId: string, pay: number) {
  n += 1;
  const designationId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } })).id;
  return (await admin.employee.create({ data: {
    tenantId, number: `E-${n}`, category, name: `Person ${n}`, designationId, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: pay, setBy: 'Test' }] },
  } })).id;
}
async function mark(employeeId: string, siteId: string, category: 'labor' | 'staff', date: string, code: string, overtime = 0, overtimeStatus = 'none') {
  const day0 = new Date(`${date}T00:00:00Z`), at = new Date(`${date}T13:00:00Z`);
  const where = { tenantId_siteId_date_category: { tenantId, siteId, date: day0, category } };
  const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId, date: day0, category, status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
  await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId, statusId: S[code]!, hours: code === 'P' ? 8 : 0, overtime, overtimeStatus } });
}
const cost = (c: typeof hr, more = '') => c.get(`/reports/daily-cost?from=2026-03-01&to=2026-03-04${more}`);
const at = (d: DailyCost, date: string, site: string, category: string) => d.rows.find((r) => r.date === date && r.site.id === site && r.category === category);
const rule = (key: string, how: string) => hr.post('/rules', { key, scope: 'company', value: { how }, from: '2026-03-01', reason: 'Company policy' });

beforeAll(async () => {
  const co = await makeCompany('T_COST', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  S.A = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, meaning: 'absent' } })).id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  const u = await makeUser('t_cost_hr', PW, 'company_owner', tenantId);
  const m = await makeUser('t_cost_boss', PW, 'user', tenantId);
  for (const siteId of [A, B]) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  await admin.userSite.create({ data: { tenantId, userId: m.id, siteId: A, permissions: rolePermissions('management', MODULE_KEYS) } });
  hr = call(await signIn(app, 't_cost_hr', PW));
  boss = call(await signIn(app, 't_cost_boss', PW));

  // 1 March 2026 is a Sunday. A worker at 1,500 a day; a staff member at 60,000 a month; another worker at the second site.
  worker = await person('labor', A, 1500);
  await mark(worker, A, 'labor', '2026-03-02', 'P', 2, 'approved');
  await mark(worker, A, 'labor', '2026-03-03', 'P', 3, 'pending');
  await mark(worker, A, 'labor', '2026-03-04', 'A');
  clerk = await person('staff', A, 60000);
  for (const d of ['2026-03-02', '2026-03-03', '2026-03-04']) await mark(clerk, A, 'staff', d, 'P');
  other = await person('labor', B, 1200);
  await mark(other, B, 'labor', '2026-03-02', 'P');
});
afterAll(async () => { await dropCompany('T_COST'); await admin.$disconnect(); });

describe('the daily cost estimate', () => {
  it('each day costs what payroll would pay: wage, approved overtime, staff salary ÷ 30, the paid Sunday too', async () => {
    const d = data<DailyCost>(await cost(hr));
    // 1,500 ÷ 8 × 1.5 = 281.25 an hour; 2 hours approved.
    expect(at(d, '2026-03-02', A, 'labor')).toMatchObject({ present: 1, overtimeHours: 2, basic: 1500, overtime: 562.5, cost: 2062.5 });
    // Overtime waiting for approval does not count.
    expect(at(d, '2026-03-03', A, 'labor')).toMatchObject({ present: 1, overtimeHours: 0, basic: 1500, overtime: 0, cost: 1500 });
    expect(at(d, '2026-03-04', A, 'labor')).toMatchObject({ present: 0, absent: 1, cost: 0 });
    // Staff: 60,000 ÷ 30 = 2,000 a day; the weekly holiday is paid to staff.
    expect(at(d, '2026-03-01', A, 'staff')).toMatchObject({ present: 0, cost: 2000 });
    expect(at(d, '2026-03-02', A, 'staff')).toMatchObject({ present: 1, cost: 2000 });
    expect(at(d, '2026-03-02', B, 'labor')).toMatchObject({ present: 1, cost: 1200 });
  });

  it('cost.overtime = waiting counts overtime waiting for approval; cost.days = present leaves the paid Sunday out', async () => {
    expect((await rule('cost.overtime', 'waiting')).status).toBe(201);
    expect((await rule('cost.days', 'present')).status).toBe(201);
    const d = data<DailyCost>(await cost(hr));
    expect(at(d, '2026-03-03', A, 'labor')).toMatchObject({ overtimeHours: 3, overtime: 843.75, cost: 2343.75 });
    expect(at(d, '2026-03-01', A, 'staff')).toMatchObject({ cost: 0 });
    expect(at(d, '2026-03-02', A, 'staff')).toMatchObject({ cost: 2000 });
  });

  it('a site, a project, and only the sites the reader may see', async () => {
    expect(data<DailyCost>(await cost(hr, `&siteId=${B}`)).rows.map((r) => r.site.id)).toEqual([B]);
    const mine = data<DailyCost>(await cost(boss));
    expect(new Set(mine.rows.map((r) => r.site.id))).toEqual(new Set([A]));
    expect((await cost(boss, `&siteId=${B}`)).status).toBe(404);
  });

  it('refuses dates the wrong way round and more than 92 days', async () => {
    expect((await hr.get('/reports/daily-cost?from=2026-03-04&to=2026-03-01')).status).toBe(400);
    expect((await hr.get('/reports/daily-cost?from=2026-01-01&to=2026-06-30')).status).toBe(400);
  });
});
