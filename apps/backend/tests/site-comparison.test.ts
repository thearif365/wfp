import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, rolePermissions, toCents, type PayrollRunDetail, type SiteComparison } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// Site comparison (Phase 9, Management): finalized payroll per site and month, never estimates, only sites the reader may see.
const app = createApp();
const PW = 'Pa#12345';
let tenantId = '', A = '', B = '', projectId = '';
const S: Record<string, string> = {};
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
});
let hr: ReturnType<typeof call>, boss: ReturnType<typeof call>, blind: ReturnType<typeof call>;
const data = <T>(r: request.Response) => { if (r.status >= 300) throw new Error(`${r.status}: ${r.body.error?.message}`); return r.body.data as T; };
const runs: Record<string, PayrollRunDetail> = {};

async function worker(siteId: string, pay: number, n: number) {
  const designationId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } })).id;
  return (await admin.employee.create({ data: {
    tenantId, number: `L-${n}`, category: 'labor', name: `Worker ${n}`, designationId, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: pay, setBy: 'Test' }] },
  } })).id;
}
async function present(employeeId: string, siteId: string, from: string, to: string, overtimeOn?: string) {
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() === 0) continue;
    const date = d.toISOString().slice(0, 10), day0 = new Date(d), at = new Date(`${date}T13:00:00Z`);
    const where = { tenantId_siteId_date_category: { tenantId, siteId, date: day0, category: 'labor' as const } };
    const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId, date: day0, category: 'labor', status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
    const ot = date === overtimeOn ? 2 : 0;
    await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId, statusId: S.P!, hours: 8, overtime: ot, overtimeStatus: ot ? 'approved' : 'none' } });
  }
}
async function finalized(key: string, date: string, siteId: string) {
  const run = data<PayrollRunDetail>(await hr.post('/payroll/runs', { category: 'labor', date, scope: 'site', siteId }));
  for (const step of ['submit', 'approve', 'finalize']) data(await hr.post(`/payroll/runs/${run.id}/${step}`));
  runs[key] = data<PayrollRunDetail>(await hr.get(`/payroll/runs/${run.id}`));
}

beforeAll(async () => {
  const co = await makeCompany('T_CMP', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  const u = await makeUser('t_cmp_hr', PW, 'company_owner', tenantId);
  const m = await makeUser('t_cmp_boss', PW, 'user', tenantId);
  const x = await makeUser('t_cmp_blind', PW, 'user', tenantId);
  await admin.userSite.create({ data: { tenantId, userId: m.id, siteId: A, permissions: rolePermissions('management', MODULE_KEYS) } });
  await admin.userSite.create({ data: { tenantId, userId: x.id, siteId: A, permissions: rolePermissions('management', MODULE_KEYS).filter((k) => !k.startsWith('payroll.')) } });
  void u;
  hr = call(await signIn(app, 't_cmp_hr', PW));
  boss = call(await signIn(app, 't_cmp_boss', PW));
  blind = call(await signIn(app, 't_cmp_blind', PW));
  const w1 = await worker(A, 1500, 1), w2 = await worker(B, 1300, 2);
  await present(w1, A, '2026-02-16', '2026-02-28');
  await present(w1, A, '2026-03-01', '2026-03-15', '2026-03-02');
  await present(w2, B, '2026-03-01', '2026-03-15');
  await finalized('febA', '2026-02-20', A);
  await finalized('marA', '2026-03-05', A);
  await finalized('marB', '2026-03-05', B);
}, 120_000);
afterAll(async () => { await dropCompany('T_CMP'); await admin.$disconnect(); });

const cost = (r: PayrollRunDetail) => (toCents(r.gross) - toCents(r.deductions)) / 100;

describe('site comparison', () => {
  it('puts each finalized payroll at its site, in the month its pay period ends, with totals', async () => {
    const d = data<SiteComparison>(await hr.get('/reports/site-comparison?from=2026-01&to=2026-03'));
    expect(d.months).toEqual(['2026-01', '2026-02', '2026-03']);
    const a = d.rows.find((r) => r.site.id === A)!, b = d.rows.find((r) => r.site.id === B)!;
    expect(a.months.map((m) => m.labor)).toEqual([0, cost(runs.febA!), cost(runs.marA!)]);
    expect(b.months.map((m) => m.cost)).toEqual([0, 0, cost(runs.marB!)]);
    // 2 hours at 1,500 ÷ 8 × 1.5 on 2 March.
    expect(a.months[2]!.overtime).toBe(562.5);
    expect(d.totals[2]!.cost).toBe(cost(runs.marA!) + cost(runs.marB!));
    expect(d.total.cost).toBe(cost(runs.febA!) + cost(runs.marA!) + cost(runs.marB!));
    expect(a.project?.name).toBe('Housing');
  });

  it('filters by project or site, and refuses what is not seen or too long', async () => {
    expect(data<SiteComparison>(await hr.get(`/reports/site-comparison?from=2026-03&to=2026-03&siteId=${B}`)).rows.map((r) => r.site.id)).toEqual([B]);
    expect(data<SiteComparison>(await hr.get(`/reports/site-comparison?from=2026-03&to=2026-03&projectId=${projectId}`)).rows).toHaveLength(2);
    expect((await hr.get('/reports/site-comparison?from=2024-01&to=2026-03')).status).toBe(400);
    expect((await hr.get('/reports/site-comparison?from=2026-03&to=2026-01')).status).toBe(400);
    expect((await hr.get('/reports/site-comparison?from=2026-13&to=2026-14')).status).toBe(400);
  });

  it('management of one site sees that site only; without Payroll "View" it is refused', async () => {
    const d = data<SiteComparison>(await boss.get('/reports/site-comparison?from=2026-02&to=2026-03'));
    expect(d.rows.map((r) => r.site.id)).toEqual([A]);
    expect(d.total.cost).toBe(cost(runs.febA!) + cost(runs.marA!));
    expect((await boss.get(`/reports/site-comparison?from=2026-02&to=2026-03&siteId=${B}`)).status).toBe(404);
    expect((await blind.get('/reports/site-comparison?from=2026-02&to=2026-03')).status).toBe(403);
  });
});
