import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, rolePermissions, todayIn, type Sheet } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// Acceptance test 1: twelve sites, each with its own timekeeper. Every timekeeper works only at their own site.

const app = createApp();
const PW = 'At#12345';
const SITES = 12;
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  put: (p: string, b: object) => request(app).put(`/api/v1${p}`).set('Authorization', auth).send(b),
});
type Client = ReturnType<typeof call>;
const today = todayIn('Asia/Karachi');
const url = (siteId: string) => `/attendance/register?siteId=${siteId}&date=${today}&category=labor`;

let tenantId = '', present = '';
const sites: { id: string; name: string; keeper: Client }[] = [];
let hr: Client;

beforeAll(async () => {
  const co = await makeCompany('T_ACC1', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  present = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'P' } })).id;
  const mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const projectId = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Motorway', statusId } })).id;
  const from = new Date('2026-01-01');
  for (let i = 1; i <= SITES; i += 1) {
    const code = `S${String(i).padStart(2, '0')}`, name = `Site ${i}`;
    const site = await admin.site.create({ data: { tenantId, projectId, code, name } });
    await admin.employee.create({ data: {
      tenantId, number: `L-${code}`, category: 'labor', name: `Worker of ${name}`, designationId: mason, joiningDate: from,
      assignments: { create: [{ siteId: site.id, fromDate: from }] }, pay: { create: [{ fromDate: from, amount: 1500, setBy: 'Test' }] },
    } });
    const u = await makeUser(`t_acc1_keeper${i}`, PW, 'user', tenantId);
    await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: site.id, permissions: rolePermissions('timekeeper', MODULE_KEYS) } });
    await admin.sitePerson.create({ data: { tenantId, siteId: site.id, role: 'timekeeper', userId: u.id, name: `Keeper ${i}`, fromDate: from } });
    sites.push({ id: site.id, name, keeper: call(await signIn(app, `t_acc1_keeper${i}`, PW)) });
  }
  const h = await makeUser('t_acc1_hr', PW, 'user', tenantId);
  for (const s of sites) await admin.userSite.create({ data: { tenantId, userId: h.id, siteId: s.id, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  hr = call(await signIn(app, 't_acc1_hr', PW));
}, 120_000);
afterAll(async () => { await dropCompany('T_ACC1'); await admin.$disconnect(); });

describe('twelve sites, twelve timekeepers (acceptance test 1)', () => {
  it('each timekeeper sees and enters only their own site', async () => {
    for (const [i, s] of sites.entries()) {
      const mine = (await s.keeper.get('/attendance/sites')).body.data.sites as { id: string; mayEnter: boolean }[];
      expect(mine).toEqual([expect.objectContaining({ id: s.id, mayEnter: true })]);
      const sheet = (await s.keeper.get(url(s.id))).body.data as Sheet;
      expect(sheet.people.map((p) => p.name)).toEqual([`Worker of ${s.name}`]);
      const saved = await s.keeper.put('/attendance/register', { siteId: s.id, date: today, category: 'labor', version: sheet.version, submit: true,
        entries: sheet.people.map((p) => ({ employeeId: p.id, statusId: present })) });
      expect(saved.status).toBe(200);
      // Every other site is closed to this timekeeper, for reading and for entering.
      const others = sites.filter((o) => o.id !== s.id);
      for (const o of [others[i % others.length]!, others[(i + 5) % others.length]!]) {
        expect((await s.keeper.get(url(o.id))).status).toBe(404);
        expect((await s.keeper.put('/attendance/register', { siteId: o.id, date: today, category: 'labor', version: 0, entries: [] })).status).toBe(404);
      }
    }
  }, 120_000);

  it('the lists show a timekeeper only their own site; HR sees all twelve', async () => {
    for (const s of sites) {
      const days = (await s.keeper.get(`/attendance/days?from=${today}&to=${today}`)).body.data as { total: number; rows: { site: { id: string } }[] };
      expect(days.rows.map((r) => r.site.id)).toEqual([s.id]);
      const pending = (await s.keeper.get(`/attendance/pending?from=${today}&to=${today}&due=all`)).body.data as { rows: { site: { id: string } }[] };
      expect(pending.rows.every((r) => r.site.id === s.id)).toBe(true);
    }
    expect((await hr.get('/attendance/sites')).body.data.sites).toHaveLength(SITES);
    expect((await hr.get(`/attendance/days?from=${today}&to=${today}&pageSize=50`)).body.data.total).toBe(SITES);
  }, 120_000);
});
