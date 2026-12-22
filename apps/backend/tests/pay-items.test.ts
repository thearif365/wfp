import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { advanceDue, MODULE_KEYS, rolePermissions, shareAdvances, type AdvancePage, type AdvanceRow, type PayAdjustmentRow, type PersonPayItems } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

const app = createApp();
const PW = 'Pi#12345';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
  del: (p: string) => request(app).delete(`/api/v1${p}`).set('Authorization', auth),
});
type Client = ReturnType<typeof call>;
const message = (r: request.Response) => r.body.error?.message as string;

let tenantId = '', A = '', B = '', mason = '';
let hr: Client, officer: Client, keeper: Client, hrB: Client, boss: Client, stranger: Client;
const L: Record<string, string> = {};
let n = 0;

async function person(siteId = A, category = 'labor') {
  n += 1;
  return (await admin.employee.create({ data: {
    tenantId, number: `P-${String(n).padStart(3, '0')}`, category, name: `Person ${n}`, designationId: mason, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: 1500, setBy: 'Test' }] },
  } })).id;
}
const items = (c: Client, id: string) => c.get(`/employees/${id}/pay-items`);
const give = (c: Client, employeeId: string, more: object = {}) => c.post('/advances', { employeeId, givenOn: '2026-03-02', amount: 10000, how: 'amount', perPayroll: 2500, reason: 'Child school fees', ...more });

beforeAll(async () => {
  const co = await makeCompany('T_PAYI', MODULE_KEYS), foreign = await makeCompany('T_PAYI2', MODULE_KEYS);
  tenantId = co.company.id;
  for (const c of [co, foreign]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  for (const i of await admin.listItem.findMany({ where: { tenantId, kind: { in: ['pay_item', 'payment_method'] } } })) L[i.code] = i.id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  const user = async (id: string, role: string, sites: string[], tenant = tenantId) => {
    const u = await makeUser(`t_payi_${id}`, PW, 'user', tenant);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId: tenant, userId: u.id, siteId, permissions: rolePermissions(role, MODULE_KEYS) } });
  };
  await user('hr', 'hr-manager', [A, B]);
  await user('officer', 'hr-officer', [A]);
  await user('keeper', 'timekeeper', [A]);
  await user('hrb', 'hr-officer', [B]);
  await user('boss', 'management', [A, B]);
  await user('stranger', 'hr-manager', [foreign.site.id], foreign.company.id);
  const all = await Promise.all(['hr', 'officer', 'keeper', 'hrb', 'boss', 'stranger'].map((u) => signIn(app, `t_payi_${u}`, PW)));
  [hr, officer, keeper, hrB, boss, stranger] = all.map(call) as [Client, Client, Client, Client, Client, Client];
});
beforeEach(async () => {
  n = 0;
  await admin.payrollAdjustment.deleteMany({ where: { tenantId } });
  await admin.advance.deleteMany({ where: { tenantId } });
  await admin.payComponent.deleteMany({ where: { tenantId } });
  await admin.employee.deleteMany({ where: { tenantId } });
});
afterAll(async () => { await dropCompany('T_PAYI'); await dropCompany('T_PAYI2'); await admin.$disconnect(); });

describe('the sums', () => {
  it('what a payroll takes for an advance: an amount, everything, or equal parts that add up exactly', () => {
    const a = { amount: 10000, perPayroll: null, parts: null };
    expect(advanceDue({ ...a, how: 'amount', perPayroll: 2500 }, 0)).toBe(2500);
    expect(advanceDue({ ...a, how: 'amount', perPayroll: 2500 }, 9000)).toBe(1000);
    expect(advanceDue({ ...a, how: 'all' }, 4000)).toBe(6000);
    expect(advanceDue({ ...a, how: 'all' }, 10000)).toBe(0);
    // 10,000 in 3 parts: 3,333.33 twice, then the rest.
    const three = { amount: 10000, how: 'parts' as const, perPayroll: null, parts: 3 };
    expect([advanceDue(three, 0), advanceDue(three, 3333.33), advanceDue(three, 6666.66)]).toEqual([3333.33, 3333.33, 3333.34]);
  });
  it('the most that may be taken is shared out oldest first; the rest stays owing', () => {
    expect(shareAdvances([3000, 2000], 10000, 50)).toEqual([3000, 2000]);
    expect(shareAdvances([3000, 2000], 8000, 50)).toEqual([3000, 1000]);
    expect(shareAdvances([3000], 0, 50)).toEqual([0]);
    expect(shareAdvances([100.5], 201.01, 50)).toEqual([100.5]);
  });
});

describe('allowances and deductions of a person', () => {
  it('HR sets them with dates; a new amount ends the old one; overlaps are refused', async () => {
    const p = await person();
    const add = (more: object) => hr.post(`/employees/${p}/pay-items`, { itemId: L.FOOD, basis: 'day', amount: 150, from: '2026-03-01', ...more });
    expect((await add({})).status).toBe(201);
    const later = await add({ amount: 200, from: '2026-05-01' });
    expect(later.status).toBe(201);
    const rows = (later.body.data as PersonPayItems).rows;
    expect(rows.map((r) => [r.item.name, r.amount, r.from, r.to])).toEqual([['Food allowance', 200, '2026-05-01', null], ['Food allowance', 150, '2026-03-01', '2026-04-30']]);
    const clash = await add({ amount: 175, from: '2026-04-01', to: '2026-04-15' });
    expect([clash.status, message(clash)]).toEqual([400, 'Food allowance is already set from 01/03/2026 to 30/04/2026. Give that one a last day first, or pick other dates.']);
    const camp = await hr.post(`/employees/${p}/pay-items`, { itemId: L.CAMP, basis: 'period', amount: 500, from: '2026-03-01' });
    expect(camp.status).toBe(201);
    expect((camp.body.data as PersonPayItems).rows.find((r) => r.item.code === 'CAMP')?.item.kind).toBe('deduction');
    const housing = await hr.post(`/employees/${p}/pay-items`, { itemId: L.HOUSING, basis: 'period', amount: 500, from: '2026-03-01' });
    expect([housing.status, message(housing)]).toEqual([400, 'Accommodation allowance is not for labor. Pick another, or change the list under Lists.']);
    const open = rows[0]!;
    expect(((await hr.post(`/employees/${p}/pay-items/${open.id}/end`, { lastDay: '2026-06-30' })).body.data as PersonPayItems).rows[0]!.to).toBe('2026-06-30');
    expect((await hr.del(`/employees/${p}/pay-items/${open.id}`)).status).toBe(200);
    expect(((await items(hr, p)).body.data as PersonPayItems).rows).toHaveLength(2);
    expect(await admin.auditLog.count({ where: { tenantId, entity: 'pay_item' } })).toBe(5); // three added, one ended, one removed
  });

  it('like wages: the HR officer sees but cannot change them, the timekeeper cannot see them, other sites and companies nothing', async () => {
    const p = await person(), q = await person(B);
    await hr.post(`/employees/${p}/pay-items`, { itemId: L.FOOD, basis: 'day', amount: 150, from: '2026-03-01' });
    expect(((await items(officer, p)).body.data as PersonPayItems)).toMatchObject({ mayChange: false, rows: [{ amount: 150 }] });
    expect((await officer.post(`/employees/${p}/pay-items`, { itemId: L.TRAVEL, basis: 'day', amount: 50, from: '2026-03-01' })).status).toBe(403);
    expect((await items(keeper, p)).status).toBe(403);
    expect((await items(hrB, p)).status).toBe(404);
    expect((await items(stranger, p)).status).toBe(404);
    expect((await hr.post(`/employees/${q}/pay-items`, { itemId: L.STAFF ?? L.FOOD, basis: 'period', amount: 0, from: '2026-03-01' })).status).toBe(400);
  });
});

describe('advances', () => {
  it('given with a number; paid back in cash; never more than is left; cancelled only while nothing came back', async () => {
    const p = await person();
    const r = await give(hr, p, { paymentMethodId: L.CASH });
    expect(r.status).toBe(201);
    const a = r.body.data as AdvanceRow;
    expect(a).toMatchObject({ number: expect.stringMatching(/^AD-S01-\d{2}-\d{5}$/), state: 'open', left: 10000, next: 2500, paymentMethod: { name: 'Cash' }, mayRepay: true, mayCancel: true });
    const too = await hr.post(`/advances/${a.id}/repay`, { date: '2026-03-10', amount: 20000 });
    expect([too.status, message(too)]).toEqual([400, 'Only 10,000 is left of this advance.']);
    const back = (await hr.post(`/advances/${a.id}/repay`, { date: '2026-03-10', amount: 9000, note: 'Brought it back' })).body.data as AdvanceRow;
    expect(back).toMatchObject({ recovered: 9000, left: 1000, next: 1000, mayCancel: false });
    const no = await hr.post(`/advances/${a.id}/cancel`, { reason: 'x' });
    expect([no.status, message(no)]).toEqual([409, 'Part of this advance came back already, so it cannot be cancelled. Record the rest as paid back instead.']);
    expect(((await hr.del(`/advances/${a.id}/repayments/${back.recoveries[0]!.id}`)).body.data as AdvanceRow).left).toBe(10000);
    expect(((await hr.post(`/advances/${a.id}/cancel`, { reason: 'Given by mistake' })).body.data as AdvanceRow).state).toBe('cancelled');
    expect((await hr.post(`/advances/${a.id}/repay`, { date: '2026-03-10', amount: 1 })).status).toBe(400);
    expect(await admin.auditLog.count({ where: { tenantId, entity: 'advance' } })).toBe(4);
  });

  it('plans are checked; the list filters and adds up what is open', async () => {
    const p = await person(), q = await person();
    expect(message(await give(hr, p, { perPayroll: 20000 }))).toBe('What each payroll takes is more than the advance. Pick "All at the next payroll" instead.');
    expect(message(await give(hr, p, { how: 'parts', perPayroll: null, parts: 0 }))).toBe('Enter the number of parts, from 1 to 60.');
    expect(message(await give(hr, p, { startsOn: '2026-03-01' }))).toBe('The recovery cannot start before the advance was given.');
    expect(message(await give(hr, p, { givenOn: '2025-12-31' }))).toBe('Person 1 joined after that day.');
    const parts = (await give(hr, p, { how: 'parts', perPayroll: null, parts: 3, amount: 10000 })).body.data as AdvanceRow;
    expect(parts.next).toBe(3333.33);
    const done = (await give(hr, q, { how: 'all', perPayroll: null, amount: 500 })).body.data as AdvanceRow;
    await hr.post(`/advances/${done.id}/repay`, { date: '2026-03-03', amount: 500 });
    const list = async (more = '') => (await hr.get(`/advances?${more}`)).body.data as AdvancePage;
    expect((await list()).totals).toEqual({ amount: 10500, recovered: 500, left: 10000 });
    expect((await list('state=open')).rows.map((x) => x.employee.name)).toEqual(['Person 1']);
    expect((await list('state=recovered')).rows.map((x) => x.employee.name)).toEqual(['Person 2']);
    expect((await list('q=person 2')).rows).toHaveLength(1);
  });

  it('who may do what', async () => {
    const p = await person(), q = await person(B);
    const a = (await give(hr, p)).body.data as AdvanceRow;
    expect((await give(officer, p)).status).toBe(201);
    expect((await give(boss, p)).status).toBe(403);
    expect(((await boss.get('/advances')).body.data as AdvancePage).rows.every((r) => !r.mayRepay && !r.mayCancel)).toBe(true);
    expect((await give(keeper, p)).status).toBe(403);
    expect((await keeper.get('/advances')).status).toBe(403);
    expect((await give(hrB, p)).status).toBe(404);
    expect((await hrB.post(`/advances/${a.id}/repay`, { date: '2026-03-10', amount: 1 })).status).toBe(404);
    expect(((await hrB.get('/advances')).body.data as AdvancePage).rows).toEqual([]);
    expect(((await stranger.get('/advances')).body.data as AdvancePage).rows).toEqual([]);
    expect((await stranger.post(`/advances/${a.id}/cancel`, { reason: 'x' })).status).toBe(404);
    // Moved to another site: HR there sees the advance, to recover it.
    await admin.assignment.updateMany({ where: { employeeId: p }, data: { toDate: new Date('2026-03-31') } });
    await admin.assignment.create({ data: { tenantId, employeeId: p, siteId: B, fromDate: new Date('2026-04-01') } });
    expect(((await hrB.get('/advances')).body.data as AdvancePage).rows.map((r) => r.number)).toContain(a.number);
    expect(((await hrB.get(`/advances?employeeId=${q}`)).body.data as AdvancePage).rows).toEqual([]);
  });

  it('the search finds an advance by its number, only for whoever may see payroll there', async () => {
    const p = await person();
    const a = (await give(hr, p)).body.data as AdvanceRow;
    const hits = async (c: Client) => ((await c.get(`/search?q=${encodeURIComponent(a.number)}`)).body.data as { type: string; id: string; link: string }[]).filter((h) => h.type === 'advance');
    const found = await hits(hr);
    expect(found).toHaveLength(1);
    expect(found[0].link).toContain(`open=${a.id}`);
    expect(await hits(keeper)).toEqual([]);
    expect(await hits(stranger)).toEqual([]);
  });
});

describe('one-off amounts', () => {
  it('HR adds an earning or a deduction for the payroll of a date; one a payroll has taken cannot be removed', async () => {
    const p = await person();
    const add = (more: object) => hr.post('/pay-adjustments', { employeeId: p, kind: 'earning', amount: 1200, forDate: '2026-03-10', reason: 'Bonus for the slab pour', ...more });
    const a = (await add({})).body.data as PayAdjustmentRow;
    expect(a).toMatchObject({ kind: 'earning', amount: 1200, used: false, mayRemove: true, item: null });
    expect(message(await add({ itemId: L.MESS }))).toBe('Mess charges is a deduction. Pick the other kind, or another item.');
    const mess = (await add({ kind: 'deduction', itemId: L.MESS, amount: 300 })).body.data as PayAdjustmentRow;
    expect(mess.item?.name).toBe('Mess charges');
    expect(((await hr.get(`/pay-adjustments?employeeId=${p}`)).body.data as PayAdjustmentRow[])).toHaveLength(2);
    // As if a payroll had taken it.
    const run = await admin.payrollRun.create({ data: { tenantId, number: 'LP-TEST-1', category: 'labor', periodFrom: new Date('2026-03-01'), periodTo: new Date('2026-03-15'), scope: 'site', siteId: A, calculatedAt: new Date(), calculatedBy: 'Test', calculatedById: tenantId, createdBy: 'Test', createdById: tenantId } });
    const taker = await admin.payrollItem.create({ data: { tenantId, runId: run.id, employeeId: p, siteId: A, periodFrom: run.periodFrom, periodTo: run.periodTo, employeeNumber: 'x', employeeName: 'x', designation: 'x', siteName: 'x' } });
    await admin.payrollAdjustment.update({ where: { id: mess.id }, data: { payrollItemId: taker.id } });
    expect(((await hr.get('/pay-adjustments?open=true')).body.data as PayAdjustmentRow[]).map((x) => x.id)).toEqual([a.id]);
    const taken = await hr.del(`/pay-adjustments/${mess.id}`);
    expect([taken.status, message(taken)]).toEqual([409, 'A payroll has taken this amount already. Add an opposite one instead.']);
    expect((await boss.del(`/pay-adjustments/${a.id}`)).status).toBe(403);
    expect((await hrB.del(`/pay-adjustments/${a.id}`)).status).toBe(404);
    expect((await hr.del(`/pay-adjustments/${a.id}`)).status).toBe(200);
    expect((await keeper.get('/pay-adjustments')).status).toBe(403);
  });
});
