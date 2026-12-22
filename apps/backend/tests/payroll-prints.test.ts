import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, rolePermissions, type PayrollPrint, type PayrollRunDetail, type PayrollRunPage, type PayrollSummary } from '@wfp/shared';
import { createApp } from '../src/app';
import { withContext } from '../src/db/prisma';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// What the payroll prints are made from: wage slip numbers given at finalize, the print data (with how each worker is paid, only for
// who may see wages), the summary by site for the accountant (days at the site worked, the rest at the site that paid), and the
// filters of Payroll History.
const app = createApp();
const PW = 'Pp#12345';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
});
type Client = ReturnType<typeof call>;
const data = <T>(r: request.Response) => { if (r.status >= 300) throw new Error(`${r.status}: ${r.body.error?.message}`); return r.body.data as T; };

let tenantId = '', A = '', B = '', mason = '', bank = '';
const U: Record<string, string> = {};
let hr: Client, siteA: Client, noWages: Client;
const S: Record<string, string> = {};
let n = 0;

const addDay = (d: string, by: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + by); return x.toISOString().slice(0, 10); };
const WORKDAYS = Array.from({ length: 15 }, (_, i) => addDay('2026-03-01', i)).filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0);

async function person(places: { siteId: string; from: string; to?: string }[], wage = 1500, more: object = {}) {
  n += 1;
  return (await admin.employee.create({ data: {
    tenantId, number: `W-${String(n).padStart(3, '0')}`, category: 'labor', name: `Worker ${n}`, designationId: mason, joiningDate: new Date('2026-01-01'), ...more,
    assignments: { create: places.map((p) => ({ siteId: p.siteId, fromDate: new Date(p.from), toDate: p.to ? new Date(p.to) : null })) },
    pay: { create: [{ fromDate: new Date('2026-01-01'), amount: wage, setBy: 'Test' }] },
  } })).id;
}
async function mark(employeeId: string, siteId: string, date: string) {
  const at = new Date(`${date}T18:00:00Z`), day0 = new Date(`${date}T00:00:00Z`);
  const where = { tenantId_siteId_date_category: { tenantId, siteId, date: day0, category: 'labor' } };
  const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: {
    tenantId, siteId, date: day0, category: 'labor', status: 'submitted', submittedBy: 'Keeper', submittedById: U.hr, submittedAt: at, lockedAt: at,
  } });
  await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId, statusId: S.P!, hours: 8 } });
}
const finalized = async (siteId: string) => {
  let r = data<PayrollRunDetail>(await hr.post('/payroll/runs', { category: 'labor', date: '2026-03-10', scope: 'site', siteId }));
  r = data(await hr.post(`/payroll/runs/${r.id}/submit`));
  r = data(await hr.post(`/payroll/runs/${r.id}/approve`));
  return data<PayrollRunDetail>(await hr.post(`/payroll/runs/${r.id}/finalize`));
};

beforeAll(async () => {
  const co = await makeCompany('T_PPR', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  bank = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'payment_method' } })).id;
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'RAVI', name: 'Ravi Bridge', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  const user = async (id: string, permissions: string[], sites: string[]) => {
    const u = await makeUser(`t_ppr_${id}`, PW, 'user', tenantId);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions } });
    U[id] = u.id;
  };
  await user('hr', rolePermissions('hr-manager', MODULE_KEYS), [A, B, co.site.id]);
  await user('sitea', rolePermissions('management', MODULE_KEYS), [A]);
  await user('nowages', rolePermissions('management', MODULE_KEYS).filter((p) => p !== 'wages.view'), [A, B]);
  [hr, siteA, noWages] = (await Promise.all(['hr', 'sitea', 'nowages'].map((u) => signIn(app, `t_ppr_${u}`, PW)))).map(call) as [Client, Client, Client];
});
afterAll(async () => { await dropCompany('T_PPR'); await admin.$disconnect(); });

let runA: PayrollRunDetail, runB: PayrollRunDetail;
let stays = '', moved = '', second = '';

describe('wage slips and the print data', () => {
  it('finalize gives each worker a wage slip number, in employee number order, that never changes', async () => {
    stays = await person([{ siteId: A, from: '2026-01-01' }], 1500, { fatherName: 'Khalid Mehmood', cnic: '3520212345671', paymentMethodId: bank, bankName: 'Meezan Bank', accountTitle: 'Worker 1', accountNumber: '0123-4567' });
    second = await person([{ siteId: A, from: '2026-01-01' }], 1400);
    for (const d of WORKDAYS) { await mark(stays, A, d); await mark(second, A, d); }
    let r = data<PayrollRunDetail>(await hr.post('/payroll/runs', { category: 'labor', date: '2026-03-10', scope: 'site', siteId: A }));
    expect(r.items.every((i) => i.slipNumber === null)).toBe(true);
    await hr.post(`/payroll/runs/${r.id}/submit`); await hr.post(`/payroll/runs/${r.id}/approve`);
    r = data(await hr.post(`/payroll/runs/${r.id}/finalize`));
    runA = r;
    expect(r.items.map((i) => [i.employee.number, i.slipNumber])).toEqual([['W-001', 'WS-S01-25-00001'], ['W-002', 'WS-S01-25-00002']]);
    const ctx = { tenantId, userId: U.hr! };
    await expect(withContext(ctx, (tx) => tx.payrollItem.update({ where: { id: r.items[0]!.id }, data: { slipNumber: 'WS-OTHER' } }))).rejects.toThrow(/payroll_frozen/);
  });

  it('the print data has every line, and how each worker is paid only for who may see wages', async () => {
    const p = data<PayrollPrint>(await hr.get(`/payroll/runs/${runA.id}/print`));
    expect(p.run).toMatchObject({ number: runA.number, status: 'finalized', approvedBy: expect.stringContaining('t_ppr_hr'), finalizedAt: expect.any(String) });
    const one = p.items.find((i) => i.employee.id === stays)!;
    expect(one).toMatchObject({ fatherName: 'Khalid Mehmood', cnic: '3520212345671', slipNumber: 'WS-S01-25-00001', net: 18000, active: true,
      payment: { method: expect.any(String), bank: 'Meezan Bank', title: 'Worker 1', account: '0123-4567' } });
    expect(one.lines).toEqual([expect.objectContaining({ code: 'days', quantity: 12, rate: 1500, amount: 18000 })]);
    const blind = data<PayrollPrint>(await noWages.get(`/payroll/runs/${runA.id}/print`));
    expect(blind.items.every((i) => i.payment === null)).toBe(true);
    expect(JSON.stringify(blind)).not.toContain('0123-4567');
  });
});

describe('the summary by site', () => {
  it('a worker who moved: each day at the site worked, the one-off amount and the advance at the site that paid; the rows add up', async () => {
    moved = await person([{ siteId: A, from: '2026-01-01', to: '2026-03-08' }, { siteId: B, from: '2026-03-09' }], 1000);
    for (const d of WORKDAYS) await mark(moved, d < '2026-03-09' ? A : B, d);
    expect((await hr.post('/pay-adjustments', { employeeId: moved, kind: 'earning', amount: 700, forDate: '2026-03-12', reason: 'Night pour' })).status).toBe(201);
    expect((await hr.post('/advances', { employeeId: moved, givenOn: '2026-03-02', amount: 2000, how: 'all', reason: 'Rent' })).status).toBe(201);
    runB = await finalized(B);
    const item = runB.items.find((i) => i.employee.id === moved)!;
    // 6 days at A (2 to 7 March), 6 at B (9 to 14 March); the advance takes 2,000 of 12,700 (within half).
    expect(item).toMatchObject({ gross: 12700, advances: 2000, net: 10700 });

    const s = data<PayrollSummary>(await hr.get('/payroll/summary?category=labor&from=2026-03-01&to=2026-03-31'));
    expect(s.runs).toBe(2);
    const a = s.rows.find((r) => r.site.id === A)!, b = s.rows.find((r) => r.site.id === B)!;
    expect(a).toMatchObject({ project: { code: 'RAVI' }, site: { code: 'S01' }, people: 3, days: 30, basic: 18000 + 16800 + 6000, allowances: 0, advances: 0, net: 40800 });
    expect(b).toMatchObject({ site: { code: 'S02' }, people: 1, days: 6, basic: 6000, allowances: 700, gross: 6700, advances: 2000, net: 4700 });
    expect(a.net + b.net).toBe(runA.net + runB.net);
  });

  it('only the sites the reader may see; a reversed payroll and a later period are not counted', async () => {
    const mine = data<PayrollSummary>(await siteA.get('/payroll/summary?category=labor&from=2026-03-01&to=2026-03-31'));
    expect(mine.rows.map((r) => r.site.code)).toEqual(['S01']);
    expect(mine.runs).toBe(2); // the payroll of Mall Road paid days worked at Canal Road
    expect(data<PayrollSummary>(await hr.get('/payroll/summary?category=labor&from=2026-04-01&to=2026-04-30')).rows).toEqual([]);
    expect((await hr.get('/payroll/summary?category=labor&from=2026-03-31&to=2026-03-01')).status).toBe(400);
    data(await hr.post(`/payroll/runs/${runB.id}/reverse`, { reason: 'Wrong site' }));
    const after = data<PayrollSummary>(await hr.get('/payroll/summary?category=labor&from=2026-03-01&to=2026-03-31'));
    expect(after.rows.map((r) => [r.site.code, r.net])).toEqual([['S01', 34800]]);
  });
});

describe('Payroll History', () => {
  it('done = finalized, paid or reversed; filters by dates and by site', async () => {
    const done = data<PayrollRunPage>(await hr.get('/payroll/runs?category=labor&status=done'));
    expect(done.rows.map((r) => r.status).sort()).toEqual(['finalized', 'reversed']);
    expect(data<PayrollRunPage>(await hr.get('/payroll/runs?category=labor&status=done&from=2026-04-01')).rows).toEqual([]);
    expect(data<PayrollRunPage>(await hr.get('/payroll/runs?category=labor&status=done&from=2026-03-15&to=2026-03-15')).total).toBe(2);
    expect(data<PayrollRunPage>(await hr.get(`/payroll/runs?category=labor&status=done&siteId=${B}`)).rows.map((r) => r.number)).toEqual([runB.number]);
  });
});
