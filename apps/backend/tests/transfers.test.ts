import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, MODULE_KEYS, needsApproval, rolePermissions, todayIn } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

const app = createApp();
const PW = 'Tr#12345';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
  put: (p: string, b: object) => request(app).put(`/api/v1${p}`).set('Authorization', auth).send(b),
  del: (p: string) => request(app).delete(`/api/v1${p}`).set('Authorization', auth),
});
type Client = ReturnType<typeof call>;
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);
const message = (r: request.Response) => r.body.error?.message as string;

let tenantId = '', A = '', B = '', C = '', office = '', mason = '';
let hr: Client, officer: Client, atA: Client, atB: Client, keeper: Client, stranger: Client;
let n = 0;

/** Someone new at site A, with a wage. */
async function person(siteId = A, joined = -40) {
  n += 1;
  return (await admin.employee.create({ data: {
    tenantId, number: `T-${n}`, category: 'labor', name: `Mover ${n}`, cnic: `33333${String(n).padStart(7, '0')}1`, designationId: mason, joiningDate: new Date(day(joined)),
    assignments: { create: [{ siteId, fromDate: new Date(day(joined)) }] }, pay: { create: [{ fromDate: new Date(day(joined)), amount: 1500, setBy: 'Test' }] },
  } })).id;
}
/** Sets one of the two rules from today on, for everybody or for labor or staff. */
const rule = async (key: 'transfer.approval' | 'own.transfer', value: object, category: string | null = null) => {
  await admin.rule.deleteMany({ where: { tenantId, key, category } });
  await admin.rule.create({ data: { tenantId, key, category, value, before: {}, fromDate: new Date(day(0)), status: 'active', reason: 'x', createdBy: 'Test', createdById: tenantId } });
};
const body = (id: string, more: object = {}) => ({ employeeIds: [id], toSiteId: B, startDate: day(3), reason: 'More hands needed', ...more });
const worked = async (id: string) => (await admin.assignment.findMany({ where: { employeeId: id }, orderBy: { fromDate: 'asc' } }))
  .map((a) => [a.siteId, a.fromDate.toISOString().slice(0, 10), a.toDate?.toISOString().slice(0, 10) ?? null]);

beforeAll(async () => {
  const co = await makeCompany('T_TRA', MODULE_KEYS), other = await makeCompany('T_TRA2', MODULE_KEYS);
  tenantId = co.company.id; office = co.site.id;
  for (const c of [co, other]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const [p1, p2] = await Promise.all(['P1', 'P2'].map((code) => admin.project.create({ data: { tenantId, code, name: code, statusId } })));
  const site = async (code: string, projectId: string) => (await admin.site.create({ data: { tenantId, code, name: `Site ${code}`, projectId } })).id;
  A = await site('AA', p1!.id); B = await site('BB', p1!.id); C = await site('CC', p2!.id); // A and B share a project
  const make = async (id: string, permissions: string[], sites: string[]) => {
    const u = await makeUser(`t_tra_${id}`, PW, 'user', tenantId);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions } });
  };
  const manager = rolePermissions('hr-manager', MODULE_KEYS), helper = rolePermissions('hr-officer', MODULE_KEYS).filter((k) => k !== 'entry.backdate');
  await make('hr', manager, [office, A, B, C]);
  await make('officer', helper, [A, B, C]);
  await make('ata', manager, [A]);
  await make('atb', manager, [B]);
  await make('keeper', rolePermissions('timekeeper', MODULE_KEYS), [A, B]);
  await makeUser('t_tra_other', PW, 'company_owner', other.company.id);
  [hr, officer, atA, atB, keeper, stranger] = (await Promise.all(['hr', 'officer', 'ata', 'atb', 'keeper', 'other'].map((u) => signIn(app, `t_tra_${u}`, PW)))).map(call) as [Client, Client, Client, Client, Client, Client];
});
beforeEach(() => admin.rule.deleteMany({ where: { tenantId } }));
afterAll(async () => { await dropCompany('T_TRA'); await dropCompany('T_TRA2'); await admin.$disconnect(); });

describe('moving to another site', () => {
  it('a request changes nothing until it is approved; then the old days stay with the old site', async () => {
    const id = await person();
    const r = await officer.post('/transfers', body(id));
    expect(r.status).toBe(201);
    const t = r.body.data[0];
    expect(t).toMatchObject({ status: 'pending', moved: false, from: 'Site AA', to: 'Site BB', startDate: day(3), mayDecide: false, mayCancel: true, requestedBy: 'Test t_tra_officer' });
    expect(t.number).toMatch(/^TR-AA-\d\d-\d{5}$/);
    expect(await worked(id)).toEqual([[A, day(-40), null]]);
    expect((await hr.get(`/employees/${id}`)).body.data).toMatchObject({ site: { id: A }, moving: { status: 'pending', to: 'Site BB', startDate: day(3) } });
    expect(message(await officer.post('/transfers', body(id)))).toContain('already has a transfer waiting');
    expect((await officer.post('/transfers/decide', { ids: [t.id], approve: true })).status).toBe(403);

    const ok = await hr.post('/transfers/decide', { ids: [t.id], approve: true });
    expect(ok.body.data[0]).toMatchObject({ status: 'approved', moved: false, own: false, decidedBy: 'Test t_tra_hr' });
    expect(await worked(id)).toEqual([[A, day(-40), day(2)], [B, day(3), null]]);
    expect((await hr.get(`/employees/${id}`)).body.data).toMatchObject({ site: { id: A }, moving: { status: 'approved' } }); // still there until the day comes
    expect((await hr.post('/transfers/decide', { ids: [t.id], approve: false })).status).toBe(409);
    expect(message(await hr.post('/transfers', body(id, { toSiteId: C, startDate: day(9) })))).toContain('already moves to Site BB');
  });

  it('a move from today counts at once', async () => {
    const id = await person();
    expect((await hr.post('/transfers', body(id, { startDate: day(0), approve: true }))).body.data[0]).toMatchObject({ status: 'approved', moved: true, own: true });
    expect((await hr.get(`/employees/${id}`)).body.data).toMatchObject({ site: { id: B }, moving: null });
    const log = await admin.auditLog.findFirstOrThrow({ where: { tenantId, entity: 'transfer', recordId: id } });
    expect(log).toMatchObject({ action: 'approve', after: { ownRequest: true } });
  });

  it('a crew moves together, or nobody does', async () => {
    const [a, b, c] = [await person(), await person(), await person(B)];
    const bad = await hr.post('/transfers', body(a, { employeeIds: [a, b, c], approve: true }));
    expect(bad.status).toBe(400);
    expect(message(bad)).toContain('already at Site BB');
    expect(await worked(a)).toHaveLength(1);
    const good = await officer.post('/transfers', body(a, { employeeIds: [a, b] }));
    expect(good.body.data).toHaveLength(2);
    expect(new Set(good.body.data.map((t: { number: string }) => t.number)).size).toBe(2);
    expect((await hr.post('/transfers/decide', { ids: good.body.data.map((t: { id: string }) => t.id), approve: true })).status).toBe(200);
    expect([(await worked(a)).length, (await worked(b)).length]).toEqual([2, 2]);
  });

  it('two people pressing Approve at once move the person once', async () => {
    const id = await person();
    const t = (await officer.post('/transfers', body(id))).body.data[0].id;
    const both = await Promise.all([hr, hr].map((u) => u.post('/transfers/decide', { ids: [t], approve: true })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await worked(id)).toHaveLength(2);
  });

  it('refuses what cannot be', async () => {
    const id = await person();
    expect((await hr.post('/transfers', body(id, { reason: ' ' }))).status).toBe(400);
    expect((await hr.post('/transfers', body(id, { startDate: '2026-02-31' }))).status).toBe(400);
    expect(message(await hr.post('/transfers', body(id, { toSiteId: A })))).toContain('already at');
    expect(message(await hr.post('/transfers', body(id, { startDate: day(-40) })))).toContain('Pick a later date');
    expect(message(await officer.post('/transfers', body(id, { startDate: day(-1) })))).toContain('Back-dating');
    expect((await keeper.post('/transfers', body(id))).status).toBe(403);
    expect((await stranger.post('/transfers', body(id))).status).toBe(400);
    expect((await stranger.get('/transfers')).body.data.total).toBe(0);
    await admin.site.update({ where: { id: C }, data: { isActive: false } });
    expect(message(await hr.post('/transfers', body(id, { toSiteId: C })))).toContain('switched off');
    await admin.site.update({ where: { id: C }, data: { isActive: true } });
    await hr.post(`/employees/${id}/leave`, { lastDay: day(0) });
    expect(message(await hr.post('/transfers', body(id)))).toContain('last day');
  });
});

describe('business rules', () => {
  it('works out which moves wait', () => {
    const p = { projectId: 'p' }, q = { projectId: 'q' }, none = { projectId: null };
    expect([needsApproval('always', p, p), needsApproval('project', p, p), needsApproval('project', p, q), needsApproval('project', none, p), needsApproval('project', p, none), needsApproval('never', p, q)])
      .toEqual([true, false, true, true, true, false]);
  });

  it('"No approval": the move counts at once, for an officer too', async () => {
    await rule('transfer.approval', { how: 'never' });
    expect((await officer.post('/transfers', body(await person()))).body.data[0]).toMatchObject({ status: 'approved', decidedBy: null, own: false });
    // Staff can have a rule of their own.
    await rule('transfer.approval', { how: 'always' }, 'labor');
    expect((await officer.post('/transfers', body(await person()))).body.data[0].status).toBe('pending');
    expect((await officer.get('/transfers/rules')).body.data).toEqual({ labor: { approval: 'always', own: true }, staff: { approval: 'never', own: true } });
    await admin.rule.deleteMany({ where: { tenantId, category: 'labor' } });
  });

  it('"Only to another project": inside the project it counts at once, outside it waits', async () => {
    await rule('transfer.approval', { how: 'project' });
    expect((await officer.post('/transfers', body(await person()))).body.data[0].status).toBe('approved');
    expect((await officer.post('/transfers', body(await person(), { toSiteId: C }))).body.data[0].status).toBe('pending');
  });

  it('"Someone else must approve": not your own request', async () => {
    await rule('own.transfer', { yes: false });
    const id = await person();
    expect(message(await hr.post('/transfers', body(id, { approve: true })))).toContain('Someone else must approve');
    const t = (await hr.post('/transfers', body(id))).body.data[0];
    expect(t).toMatchObject({ status: 'pending', needsOther: true });
    expect(message(await hr.post('/transfers/decide', { ids: [t.id], approve: true }))).toContain('Someone else must approve it');
    await rule('own.transfer', { yes: true });
    expect((await hr.post('/transfers/decide', { ids: [t.id], approve: true })).body.data[0].own).toBe(true);
  });
});

describe('refusing, cancelling, leaving', () => {
  it('a refused request leaves the person where they are, with the note', async () => {
    const id = await person();
    const t = (await officer.post('/transfers', body(id))).body.data[0].id;
    expect((await hr.post('/transfers/decide', { ids: [t], approve: false, note: 'Not now' })).body.data[0]).toMatchObject({ status: 'refused', note: 'Not now' });
    expect(await worked(id)).toHaveLength(1);
    expect((await officer.post('/transfers', body(id))).status).toBe(201); // and may be asked for again
  });

  it('an approved move taken back joins the old site up again', async () => {
    const id = await person();
    const t = (await hr.post('/transfers', body(id, { approve: true }))).body.data[0].id;
    expect((await officer.post(`/transfers/${t}/cancel`)).status).toBe(403);
    expect((await hr.post(`/transfers/${t}/cancel`, { note: 'Plans changed' })).body.data.status).toBe('cancelled');
    expect(await worked(id)).toEqual([[A, day(-40), null]]);
    expect(message(await hr.post(`/transfers/${t}/cancel`))).toContain('already closed');
  });

  it('a move with another one after it cannot be taken back', async () => {
    const id = await person();
    const first = (await hr.post('/transfers', body(id, { startDate: day(-5), approve: true }))).body.data[0].id;
    await hr.post('/transfers', body(id, { toSiteId: C, startDate: day(0), approve: true }));
    expect(message(await hr.post(`/transfers/${first}/cancel`))).toContain('Something changed');
    expect(await worked(id)).toEqual([[A, day(-40), day(-6)], [B, day(-5), day(-1)], [C, day(0), null]]);
  });

  it('someone who leaves takes a waiting request with them; an approved move must be cancelled first', async () => {
    const id = await person();
    const t = (await officer.post('/transfers', body(id))).body.data[0].id;
    expect((await hr.post(`/employees/${id}/leave`, { lastDay: day(1) })).status).toBe(200);
    expect(await admin.transfer.findUnique({ where: { id: t } })).toMatchObject({ status: 'cancelled', note: 'Left work' });
    const other = await person();
    await hr.post('/transfers', body(other, { approve: true }));
    expect(message(await hr.post(`/employees/${other}/leave`, { lastDay: day(1) }))).toContain('Cancel that transfer first');
  });

  it('a site named in a transfer cannot be deleted', async () => {
    const { projectId } = await admin.site.findUniqueOrThrow({ where: { id: A } });
    const statusSite = await admin.site.create({ data: { tenantId, code: 'DD', name: 'Site DD', projectId } });
    const owner = await makeUser('t_tra_boss', PW, 'company_owner', tenantId);
    const boss = call(await signIn(app, owner.loginId, PW));
    const t = (await boss.post('/transfers', body(await person(), { toSiteId: statusSite.id }))).body.data[0].id;
    await boss.post('/transfers/decide', { ids: [t], approve: false });
    const r = await boss.del(`/sites/${statusSite.id}`);
    expect(r.status).toBe(409);
    expect(message(r)).toContain('transfers');
  });
});

describe('who sees what', () => {
  it('the new site sees the move once approved, without the name of a site it may not see', async () => {
    const id = await person();
    const t = (await officer.post('/transfers', body(id, { startDate: day(0) }))).body.data[0];
    const find = async (u: Client) => (await u.get('/transfers?pageSize=500')).body.data.rows.find((x: { id: string }) => x.id === t.id);
    expect(await find(atA)).toMatchObject({ from: 'Site AA', to: 'Another site', number: t.number, mayDecide: false });
    expect(await find(atB)).toBeUndefined();
    expect((await atB.post('/transfers/decide', { ids: [t.id], approve: true })).status).toBe(404);
    expect((await atA.post('/transfers/decide', { ids: [t.id], approve: true })).status).toBe(403); // needs the right at both sites
    expect((await atA.post('/transfers', body(await person()))).status).toBe(400); // cannot pick a site they do not see
    await hr.post('/transfers/decide', { ids: [t.id], approve: true });
    expect(await find(atB)).toMatchObject({ from: 'Another site', to: 'Site BB', number: null });
    expect((await atB.get(`/employees/${id}`)).status).toBe(200);
    expect((await atA.get(`/employees/${id}`)).status).toBe(404);
  });

  it('filters by status, site and name', async () => {
    const id = await person();
    const t = (await officer.post('/transfers', body(id, { toSiteId: C }))).body.data[0];
    const ids = async (q: string) => (await hr.get(`/transfers?${q}&pageSize=500`)).body.data.rows.map((x: { id: string }) => x.id);
    expect(await ids(`q=${encodeURIComponent(`Mover ${n}`)}`)).toEqual([t.id]);
    expect(await ids(`q=${t.number}`)).toEqual([t.id]);
    expect(await ids(`status=pending&siteId=${C}`)).toContain(t.id);
    expect(await ids(`status=approved&siteId=${C}`)).not.toContain(t.id);
  });
});

describe('history of a person', () => {
  it('tells what happened in plain words, newest first, and hides what the reader may not see', async () => {
    const made = await hr.post('/employees', { category: 'labor', name: 'History Man', designationId: mason, joiningDate: day(-30), siteId: A, cnic: '3520277777771', pay: 1500, bankName: 'Demo Bank' });
    const id = made.body.data.id;
    const same = { name: 'History Man', designationId: mason, joiningDate: day(-30), cnic: '3520277777771' };
    await hr.post(`/employees/${id}/pay`, { fromDate: day(0), amount: 1700, reason: 'Raise' });
    await hr.put(`/employees/${id}`, { ...same, phone: '0300-1234567', bankName: 'Demo Bank' });
    await hr.put(`/employees/${id}`, { ...same, phone: '0300-1234567', bankName: 'Other Bank' });
    await hr.post('/transfers', body(id, { startDate: day(0), approve: true }));
    const texts = async (u: Client) => (await u.get(`/employees/${id}/history`)).body.data.map((r: { text: string }) => r.text);
    const full = (await hr.get(`/employees/${id}/history`)).body.data;
    expect(full.map((r: { text: string }) => r.text)).toEqual(['Transfer approved', 'Details changed', 'Details changed', 'Wage changed', 'Record made']);
    expect(full[0]).toMatchObject({ kind: 'site', by: 'Test t_tra_hr', changes: [{ from: 'Site AA', to: 'Site BB' }, { to: day(0), as: 'date' }, { to: 'More hands needed' }] });
    expect(full[1].changes).toEqual([{ label: 'Bank or wallet', from: 'Demo Bank', to: 'Other Bank' }]);
    expect(full[3].changes[0]).toEqual({ label: 'Amount', from: '1500', to: '1700', as: 'money' });

    // A timekeeper: no wages, no bank, and no hint that the bank changed.
    expect(await texts(keeper)).toEqual(['Transfer approved', 'Details changed', 'Record made']);
    const seen = JSON.stringify((await keeper.get(`/employees/${id}/history`)).body);
    for (const secret of ['1500', '1700', 'Bank']) expect(seen).not.toContain(secret);
    // The new site does not learn the name of the old one.
    expect(JSON.stringify((await atB.get(`/employees/${id}/history`)).body)).not.toContain('Site AA');
    expect((await atA.get(`/employees/${id}/history`)).status).toBe(404);
    expect((await stranger.get(`/employees/${id}/history`)).status).toBe(404);
  });
});
