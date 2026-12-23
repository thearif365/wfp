import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, rolePermissions, type AdvancePage, type PayrollItemDetail, type PayrollRunDetail } from '@wfp/shared';
import { createApp } from '../src/app';
import { withContext } from '../src/db/prisma';
import { exportCompany, restoreCompany } from '../src/modules/backups/backups.service';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// The steps after a payroll is calculated: sent, sent back, approved, finalized, paid, reversed; the database lock; corrections
// of a finalized payroll going into the next one; and what may no longer change once a payroll has paid a day (acceptance test 9).
const app = createApp();
const PW = 'Ps#12345';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
  del: (p: string) => request(app).delete(`/api/v1${p}`).set('Authorization', auth),
});
type Client = ReturnType<typeof call>;
const message = (r: request.Response) => r.body.error?.message as string;
const detail = (r: request.Response) => { if (r.status >= 300) throw new Error(`${r.status}: ${message(r)}`); return r.body.data as PayrollRunDetail; };

let tenantId = '', A = '', B = '', mason = '';
const U: Record<string, string> = {};
let hr: Client, officer: Client, cashier: Client, boss: Client;
const S: Record<string, string> = {};
let n = 0;

async function person(siteId = A, wage = 1500) {
  n += 1;
  return (await admin.employee.create({ data: {
    tenantId, number: `W-${String(n).padStart(3, '0')}`, category: 'labor', name: `Worker ${n}`, designationId: mason, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: wage, setBy: 'Test' }] },
  } })).id;
}
const addDay = (d: string, by: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + by); return x.toISOString().slice(0, 10); };
const workdays = (from: string) => Array.from({ length: from.endsWith('16') ? 16 : 15 }, (_, i) => addDay(from, i)).filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0);
async function mark(employeeId: string, siteId: string, date: string, code = 'P') {
  const at = new Date(`${date}T18:00:00Z`), day0 = new Date(`${date}T00:00:00Z`);
  const where = { tenantId_siteId_date_category: { tenantId, siteId, date: day0, category: 'labor' } };
  const day = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: {
    tenantId, siteId, date: day0, category: 'labor', status: 'submitted', submittedBy: 'Keeper', submittedById: U.hr, submittedAt: at, lockedAt: at,
  } });
  await admin.attendanceEntry.create({ data: { tenantId, dayId: day.id, date: day0, employeeId, statusId: S[code]!, hours: code === 'P' ? 8 : 0 } });
}
const make = (c: Client, siteId: string, date = '2026-03-10') => c.post('/payroll/runs', { category: 'labor', date, scope: 'site', siteId });
const rule = (key: string, value: object, from: string) => admin.rule.create({ data: { tenantId, key, value, before: {}, fromDate: new Date(from), status: 'active', reason: 'Test', createdBy: 'Test', createdById: U.hr! } });
const told = (userId: string, kind: string) => admin.notification.count({ where: { userId, kind } });

beforeAll(async () => {
  const co = await makeCompany('T_PST', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'RAVI', name: 'Ravi Bridge', statusId } })).id;
  A = (await admin.site.create({ data: { tenantId, projectId, code: 'S01', name: 'Canal Road' } })).id;
  B = (await admin.site.create({ data: { tenantId, projectId, code: 'S02', name: 'Mall Road' } })).id;
  const user = async (id: string, role: string, sites: string[], extra: string[] = []) => {
    const u = await makeUser(`t_pst_${id}`, PW, 'user', tenantId);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions: [...rolePermissions(role, MODULE_KEYS), ...extra] } });
    U[id] = u.id;
  };
  await user('hr', 'hr-manager', [A, B, co.site.id]);
  await user('officer', 'hr-officer', [A, B]);
  await user('cashier', 'management', [A, B], ['payroll.pay']);
  await user('boss', 'management', [A, B]);
  [hr, officer, cashier, boss] = (await Promise.all(['hr', 'officer', 'cashier', 'boss'].map((u) => signIn(app, `t_pst_${u}`, PW)))).map(call);
});
afterAll(async () => { await dropCompany('T_PST'); await admin.$disconnect(); });

// Shared by the tests below, in order: one payroll for Canal Road, 1 to 15 March 2026.
let run: PayrollRunDetail;
let w1 = '', w2 = '', advanceId = '', bonusId = '';
const item = (r: PayrollRunDetail, id: string) => r.items.find((i) => i.employee.id === id)!;

describe('the steps of a payroll', () => {
  it('HR sends it for approval only when nothing holds it up and it is up to date; the approver sends it back, then approves it', async () => {
    w1 = await person(); w2 = await person();
    for (const d of workdays('2026-03-01')) { await mark(w1, A, d); if (d !== '2026-03-10') await mark(w2, A, d); }
    advanceId = (await hr.post('/advances', { employeeId: w1, givenOn: '2026-03-02', amount: 3000, how: 'all', reason: 'School fees' })).body.data.id;
    bonusId = (await hr.post('/pay-adjustments', { employeeId: w2, kind: 'earning', amount: 500, forDate: '2026-03-10', reason: 'Slab pour' })).body.data.id;

    run = detail(await make(officer, A));
    expect(run).toMatchObject({ status: 'calculated', stepRule: 'review', outOfDate: false, may: { submit: true, approve: false, finalize: false } });
    expect(message(await officer.post(`/payroll/runs/${run.id}/submit`))).toContain('Put right what holds the payroll up first');

    await mark(w2, A, '2026-03-10');
    expect(detail(await officer.get(`/payroll/runs/${run.id}`)).outOfDate).toBe(true);
    expect(message(await officer.post(`/payroll/runs/${run.id}/submit`))).toContain('Put right what holds');
    run = detail(await officer.post(`/payroll/runs/${run.id}/calculate`));
    expect(run).toMatchObject({ blocking: 0, outOfDate: false });
    // Any change after calculation makes it out of date again.
    await admin.attendanceEntry.updateMany({ where: { employeeId: w1, date: new Date('2026-03-03') }, data: { overtime: 2, overtimeStatus: 'approved' } });
    expect(message(await officer.post(`/payroll/runs/${run.id}/submit`))).toContain('changed since this payroll was calculated');
    await admin.attendanceEntry.updateMany({ where: { employeeId: w1, date: new Date('2026-03-03') }, data: { overtime: 0, overtimeStatus: 'none' } });
    expect(detail(await officer.get(`/payroll/runs/${run.id}`)).outOfDate).toBe(false);

    run = detail(await officer.post(`/payroll/runs/${run.id}/submit`));
    expect(run.status).toBe('pending');
    expect(await told(U.hr!, 'payroll.pending')).toBe(1);
    expect(await told(U.boss!, 'payroll.pending')).toBe(0);
    expect((await officer.post(`/payroll/runs/${run.id}/approve`)).status).toBe(403);

    expect((await hr.post(`/payroll/runs/${run.id}/send-back`, {})).status).toBe(400);
    run = detail(await hr.post(`/payroll/runs/${run.id}/send-back`, { note: 'Check the mess charges' }));
    expect(run.status).toBe('review');
    expect(await told(U.officer!, 'payroll.decided')).toBe(1);
    run = detail(await officer.post(`/payroll/runs/${run.id}/submit`));
    run = detail(await hr.post(`/payroll/runs/${run.id}/approve`));
    expect(run).toMatchObject({ status: 'approved', may: { finalize: true, unapprove: true, submit: false }, mayCalculate: false, mayDelete: false });
    expect(run.steps.map((s) => s.step)).toEqual(['submit', 'return', 'submit', 'approve']);
    expect(run.steps[1]).toMatchObject({ note: 'Check the mess charges' });
    expect(await told(U.officer!, 'payroll.decided')).toBe(2);
    // 12 days at 1,500 less the advance; 12 days at 1,500 and the bonus.
    expect(item(run, w1)).toMatchObject({ gross: 18000, advances: 3000, net: 15000 });
    expect(item(run, w2)).toMatchObject({ gross: 18500, net: 18500 });
  });

  it('an approved payroll is frozen: not calculated again or deleted, and the database refuses any change to its figures', async () => {
    expect(message(await hr.post(`/payroll/runs/${run.id}/calculate`))).toContain('approved');
    expect((await hr.del(`/payroll/runs/${run.id}`)).status).toBe(409);
    const ctx = { tenantId, userId: U.hr! };
    const one = await admin.payrollItem.findFirstOrThrow({ where: { runId: run.id } });
    await expect(withContext(ctx, (tx) => tx.payrollItem.update({ where: { id: one.id }, data: { net: 1 } }))).rejects.toThrow(/payroll_frozen/);
    await expect(withContext(ctx, (tx) => tx.payrollLine.deleteMany({ where: { itemId: one.id } }))).rejects.toThrow(/payroll_frozen/);
    await expect(withContext(ctx, (tx) => tx.payrollItemDay.updateMany({ where: { itemId: one.id }, data: { pay: 0 } }))).rejects.toThrow(/payroll_frozen/);
    await expect(withContext(ctx, (tx) => tx.payrollRun.update({ where: { id: run.id }, data: { net: 1 } }))).rejects.toThrow(/payroll_frozen/);
    await expect(withContext(ctx, (tx) => tx.payrollRun.delete({ where: { id: run.id } }))).rejects.toThrow(/payroll_frozen/);
    await expect(withContext(ctx, (tx) => tx.payrollItem.create({ data: { tenantId, runId: run.id, employeeId: w1, siteId: A, periodFrom: new Date('2026-04-01'), periodTo: new Date('2026-04-02'), employeeNumber: 'x', employeeName: 'x', designation: 'x', siteName: 'x' } }))).rejects.toThrow(/payroll_frozen/);
  });

  it('the approval can be taken back and given again; finalize writes the advance recovery and uses the one-off amount', async () => {
    run = detail(await hr.post(`/payroll/runs/${run.id}/unapprove`, { note: 'Look once more' }));
    expect(run.status).toBe('pending');
    run = detail(await hr.post(`/payroll/runs/${run.id}/approve`));
    expect(message(await cashier.post(`/payroll/runs/${run.id}/paid`, { all: true, date: '2026-03-16' }))).toContain('finalized');
    run = detail(await hr.post(`/payroll/runs/${run.id}/finalize`));
    expect(run).toMatchObject({ status: 'finalized', may: { reverse: true, unapprove: false } });
    expect(await told(U.cashier!, 'payroll.finalized')).toBe(1);
    expect(await told(U.boss!, 'payroll.finalized')).toBe(0);
    const advance = ((await hr.get(`/advances?employeeId=${w1}&state=all`)).body.data as AdvancePage).rows[0]!;
    expect(advance).toMatchObject({ id: advanceId, left: 0, state: 'recovered' });
    expect((await admin.payrollAdjustment.findUniqueOrThrow({ where: { id: bonusId } })).payrollItemId).toBe(item(run, w2).id);
  });

  it('wages are marked paid per worker, or all at once; a mark can be taken off', async () => {
    expect((await boss.post(`/payroll/runs/${run.id}/paid`, { all: true, date: '2026-03-16' })).status).toBe(403);
    expect(message(await cashier.post(`/payroll/runs/${run.id}/paid`, { all: true, date: '2099-01-01' }))).toContain('future');
    run = detail(await cashier.post(`/payroll/runs/${run.id}/paid`, { itemIds: [item(run, w1).id], date: '2026-03-16' }));
    expect(run.status).toBe('finalized');
    expect(item(run, w1)).toMatchObject({ paidOn: '2026-03-16', paidBy: expect.stringContaining('cashier') });
    run = detail(await cashier.post(`/payroll/runs/${run.id}/paid`, { all: true, date: '2026-03-17' }));
    expect(run.status).toBe('paid');
    expect(item(run, w2).paidOn).toBe('2026-03-17');
    run = detail(await cashier.post(`/payroll/runs/${run.id}/unpaid`, { itemIds: [item(run, w2).id] }));
    expect(run.status).toBe('finalized');
    run = detail(await cashier.post(`/payroll/runs/${run.id}/paid`, { all: true, date: '2026-03-17' }));
    expect(run.status).toBe('paid');
  });

  it('payMarking = run: only the whole payroll is marked paid, and the mark comes off everybody together', async () => {
    await admin.companySetting.create({ data: { tenantId, key: 'payMarking', value: 'run' } });
    try {
      run = detail(await cashier.post(`/payroll/runs/${run.id}/unpaid`, { itemIds: [item(run, w1).id] }));
      expect([run.status, item(run, w1).paidOn, item(run, w2).paidOn]).toEqual(['finalized', null, null]);
      expect(message(await cashier.post(`/payroll/runs/${run.id}/paid`, { itemIds: [item(run, w1).id], date: '2026-03-17' }))).toContain('whole payroll');
      run = detail(await cashier.post(`/payroll/runs/${run.id}/paid`, { all: true, date: '2026-03-17' }));
      expect(run.status).toBe('paid');
    } finally { await admin.companySetting.deleteMany({ where: { tenantId, key: 'payMarking' } }); }
  });
});

describe('after a payroll has paid a day (acceptance test 9)', () => {
  it('wages, allowances, rules, holidays and the sheet of a paid day cannot change; the payroll stays exactly as it was', async () => {
    const before = await admin.payrollItem.findMany({ where: { runId: run.id }, include: { lines: true, days: true }, orderBy: { employeeNumber: 'asc' } });
    expect(message(await hr.post(`/employees/${w1}/pay`, { fromDate: '2026-03-10', amount: 2000, reason: 'Raise' }))).toContain(`Payroll ${run.number} already paid up to 15/03/2026`);
    expect((await hr.post(`/employees/${w1}/pay`, { fromDate: '2026-03-16', amount: 2000, reason: 'Raise' })).status).toBe(201);
    const food = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'pay_item', code: 'FOOD' } })).id;
    expect((await hr.post(`/employees/${w1}/pay-items`, { itemId: food, amount: 100, basis: 'day', from: '2026-03-01' })).status).toBe(409);
    const multiplier = { key: 'overtime.multiplier', scope: 'company', category: 'labor', value: { workday: 2, holiday: 2 }, reason: 'New policy' };
    expect(message(await hr.post('/rules', { ...multiplier, from: '2026-03-05' }))).toContain(`Payroll ${run.number} has paid`);
    expect((await hr.post('/rules', { ...multiplier, from: '2026-03-16' })).status).toBe(201);
    expect((await hr.post('/holidays', { holidays: [{ name: 'Strike day', from: '2026-03-04', to: '2026-03-04', scope: 'company' }] })).status).toBe(409);
    const sheet = await admin.attendanceDay.findFirstOrThrow({ where: { tenantId, siteId: A, date: new Date('2026-03-04') } });
    expect(message(await hr.post(`/attendance/register/${sheet.id}/reopen`, { reason: 'Wrong marks' }))).toContain('ask for a correction');
    const after = await admin.payrollItem.findMany({ where: { runId: run.id }, include: { lines: true, days: true }, orderBy: { employeeNumber: 'asc' } });
    expect(after.map(({ paidOn: _p, paidBy: _b, paidById: _i, ...x }) => x)).toEqual(before.map(({ paidOn: _p, paidBy: _b, paidById: _i, ...x }) => x));
  });

  it('a correction of a paid day goes into the next payroll, worked out with the old rules and wage', async () => {
    // Worker 2 was in fact absent on 3 March: 1,500 too much was paid.
    const corrected = await hr.post('/attendance/corrections', { siteId: A, date: '2026-03-03', category: 'labor', employeeId: w2, statusId: S.A, reason: 'Was not there' });
    expect(corrected.status).toBeLessThan(300);
    const waiting = await admin.payrollAdjustment.findMany({ where: { employeeId: w2, source: 'correction' } });
    expect(waiting).toMatchObject([{ kind: 'deduction', amount: expect.anything(), payrollItemId: null, reason: `Correction of payroll ${run.number}: 03/03/2026` }]);
    expect(Number(waiting[0]!.amount)).toBe(1500);
    expect(waiting[0]!.forDate.toISOString().slice(0, 10)).toBe('2026-03-16');

    for (const d of workdays('2026-03-16')) for (const w of [w1, w2]) await mark(w, A, d);
    const next = detail(await make(hr, A, '2026-03-20'));
    const mine = (await hr.get(`/payroll/runs/${next.id}/items/${item(next, w2).id}`)).body.data as PayrollItemDetail;
    expect(mine.lines).toContainEqual(expect.objectContaining({ kind: 'deduction', code: 'adjustment', label: `Correction of payroll ${run.number}: 03/03/2026`, amount: 1500 }));
    // Calculating again makes no second one.
    const again = detail(await hr.post(`/payroll/runs/${next.id}/calculate`));
    expect(await admin.payrollAdjustment.count({ where: { employeeId: w2, source: 'correction' } })).toBe(1);
    // The new wage of worker 1 counts from 16 March on: 2,000 a day.
    const got = await hr.get(`/payroll/runs/${next.id}/items/${item(again, w1).id}`);
    const first = got.body.data as PayrollItemDetail;
    expect(first.lines.find((l) => l.code === 'days')).toMatchObject({ rate: 2000 });
    await hr.del(`/payroll/runs/${next.id}`);
  });
});

describe('reversing a finalized payroll', () => {
  it('needs a reason; gives back the advance and the one-off amount; what was paid is taken in the new payroll of the period', async () => {
    expect((await officer.post(`/payroll/runs/${run.id}/reverse`, { reason: 'Wrong wages' })).status).toBe(403);
    expect((await hr.post(`/payroll/runs/${run.id}/reverse`, {})).status).toBe(400);
    run = detail(await hr.post(`/payroll/runs/${run.id}/reverse`, { reason: 'Wrong wages' }));
    expect(run).toMatchObject({ status: 'reversed', reverseReason: 'Wrong wages', may: { reverse: false, pay: false } });
    expect(await admin.payrollItem.count({ where: { runId: run.id, active: true } })).toBe(0);
    const advance = ((await hr.get(`/advances?employeeId=${w1}&state=all`)).body.data as AdvancePage).rows[0]!;
    expect(advance).toMatchObject({ left: 3000, state: 'open' });
    expect((await admin.payrollAdjustment.findUniqueOrThrow({ where: { id: bonusId } })).payrollItemId).toBeNull();
    // The correction of the reversed payroll is not needed any more: the new one reads 3 March as it is now.
    expect(await admin.payrollAdjustment.count({ where: { employeeId: w2, source: 'correction' } })).toBe(0);
    expect(message(await hr.post(`/payroll/runs/${run.id}/reverse`, { reason: 'Again' }))).toContain('Only a finalized payroll');
    expect((await hr.del(`/payroll/runs/${run.id}`)).status).toBe(409);

    const again = detail(await make(hr, A));
    expect(again.number).not.toBe(run.number);
    const one = (await hr.get(`/payroll/runs/${again.id}/items/${item(again, w1).id}`)).body.data as PayrollItemDetail;
    expect(one.lines).toContainEqual(expect.objectContaining({ kind: 'deduction', label: `Already paid by payroll ${run.number}, which was reversed`, amount: 15000 }));
    expect(one.lines).toContainEqual(expect.objectContaining({ kind: 'advance', amount: 1500 }));
    // 12 days at 1,500 = 18,000 less 15,000 paid leaves 3,000; the advance may take half of it (payroll.advances, 50%).
    const two = (await hr.get(`/payroll/runs/${again.id}/items/${item(again, w2).id}`)).body.data as PayrollItemDetail;
    // Worker 2 is absent on 3 March now: 11 days at 1,500 and the bonus, less the 18,500 paid.
    expect(two).toMatchObject({ gross: 17000, deductions: 18500, net: 0, short: 1500 });
    await hr.del(`/payroll/runs/${again.id}`);
  });
});

describe('the rules for the steps', () => {
  it('payroll.steps = approve: approved at once, no sending; own.payroll = no: who prepared it must leave approving to someone else', async () => {
    const w = await person(B);
    for (const d of workdays('2026-03-01')) await mark(w, B, d);
    await rule('payroll.steps', { how: 'approve' }, '2026-01-01');
    await rule('own.payroll', { yes: false }, '2026-01-01');
    let r = detail(await make(hr, B));
    expect(r).toMatchObject({ stepRule: 'approve', needsOther: true, may: { submit: false, approve: false } });
    expect(message(await hr.post(`/payroll/runs/${r.id}/submit`))).toContain('approved at once');
    expect(message(await hr.post(`/payroll/runs/${r.id}/approve`))).toBe('You prepared this payroll. Someone else must approve it.');
    r = detail(await officer.post(`/payroll/runs/${r.id}/calculate`));
    r = detail(await hr.post(`/payroll/runs/${r.id}/approve`));
    expect(r.status).toBe('approved');
  });
});

// Last in this file: a restore signs everybody out.
describe('a backup', () => {
  it('restores approved, finalized and reversed payrolls as they were, past the database lock', async () => {
    const owner = (await makeUser('t_pst_owner', PW, 'company_owner', tenantId)).id, ctx = { tenantId, userId: owner };
    const runs = () => admin.payrollRun.findMany({ where: { tenantId }, include: { items: { orderBy: { id: 'asc' }, include: { lines: { orderBy: { id: 'asc' } }, days: { orderBy: { id: 'asc' } } } } }, orderBy: { number: 'asc' } });
    const before = await runs();
    expect(before.map((r) => r.status).sort()).toEqual(['approved', 'reversed']);
    const made = JSON.stringify(await withContext(ctx, (tx) => exportCompany(tx, tenantId, 'manual')));
    await withContext(ctx, (tx) => restoreCompany(tx, ctx, tenantId, JSON.parse(made)), { timeout: 60_000 });
    expect(await runs()).toEqual(before);
  });
});
