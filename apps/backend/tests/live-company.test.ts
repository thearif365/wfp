import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { MODULE_KEYS } from '@wfp/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

/**
 * Phase 10: a live company kept apart from the demo. The demo mark (strip, no paid marks) and the "Getting ready" list.
 */
const app = createApp();
process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-test-'));
const PW = 'Lv#12345';
const api = '/api/v1';
let L: Awaited<ReturnType<typeof makeCompany>>, D: Awaited<ReturnType<typeof makeCompany>>;
let boss = '', demoBoss = '', hr = '', platform = '';
const as = (auth: string) => ({
  get: (p: string) => request(app).get(api + p).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(api + p).set('Authorization', auth).send(b),
  put: (p: string, b: object) => request(app).put(api + p).set('Authorization', auth).send(b),
});
const ready = async (auth = boss) => {
  const r = await as(auth).get('/getting-ready');
  expect(r.status).toBe(200);
  return { show: r.body.data.show as boolean, done: Object.fromEntries((r.body.data.items as { key: string; done: boolean }[]).map((i) => [i.key, i.done])) };
};

beforeAll(async () => {
  L = await makeCompany('T_LIVE', MODULE_KEYS);
  D = await makeCompany('T_LDEMO', MODULE_KEYS);
  await admin.company.update({ where: { id: D.company.id }, data: { isDemo: true } });
  await makeUser('t_lv_boss', PW, 'company_owner', L.company.id);
  await makeUser('t_lv_demo', PW, 'company_owner', D.company.id);
  await makeUser('t_lv_hr', PW, 'user', L.company.id);
  await makeUser('t_lv_platform', PW, 'platform_owner');
  [boss, demoBoss, hr, platform] = await Promise.all(['t_lv_boss', 't_lv_demo', 't_lv_hr', 't_lv_platform'].map((u) => signIn(app, u, PW)));
});
afterAll(async () => {
  await dropCompany('T_LIVE');
  await dropCompany('T_LDEMO');
  await dropCompany('T_LNEW');
  await admin.user.deleteMany({ where: { loginId: { in: ['t_lv_platform', 't_lv_new'] } } });
  await admin.$disconnect();
  fs.rmSync(process.env.BACKUP_DIR!, { recursive: true, force: true });
});

describe('the demo mark', () => {
  it('sign-in tells the screens whether the company is a demo', async () => {
    expect((await as(demoBoss).get('/auth/me')).body.data.company.isDemo).toBe(true);
    expect((await as(boss).get('/auth/me')).body.data.company.isDemo).toBe(false);
  });

  it('a demo company\'s payroll cannot be marked paid; a live company goes on to the payroll itself', async () => {
    const id = randomUUID();
    const demo = await as(demoBoss).post(`/payroll/runs/${id}/paid`, { all: true, date: '2026-12-01' });
    expect(demo.status).toBe(409);
    expect(demo.body.error.message).toMatch(/demo company/);
    expect((await as(boss).post(`/payroll/runs/${id}/paid`, { all: true, date: '2026-12-01' })).status).toBe(404);
  });

  it('a new company is live; only the platform owner switches the mark, and it is logged', async () => {
    const made = await as(platform).post('/platform/companies', {
      code: 'T_LNEW', name: 'Test New Live', enabledModules: [], owner: { loginId: 't_lv_new', name: 'New Boss', password: PW },
    });
    expect(made.status).toBe(201);
    expect(made.body.data.isDemo).toBe(false);
    const c = made.body.data;
    const on = await as(platform).put(`/platform/companies/${c.id}`, { code: c.code, name: c.name, enabledModules: c.enabledModules, isDemo: true });
    expect(on.body.data.isDemo).toBe(true);
    // Leaving it out keeps it as it is.
    expect((await as(platform).put(`/platform/companies/${c.id}`, { code: c.code, name: 'Renamed', enabledModules: c.enabledModules })).body.data.isDemo).toBe(true);
    const list = (await as(platform).get('/platform/companies')).body.data as { code: string; isDemo: boolean }[];
    expect(list.find((x) => x.code === 'T_LNEW')?.isDemo).toBe(true);
    // The company's own profile page cannot switch it.
    const newBoss = await signIn(app, 't_lv_new', PW);
    const profile = await as(newBoss).put('/company', { name: 'Renamed', isDemo: false });
    expect(profile.status).toBe(200);
    expect((await admin.company.findUniqueOrThrow({ where: { id: c.id } })).isDemo).toBe(true);
    const log = await admin.auditLog.findFirst({ where: { tenantId: c.id, entity: 'company', action: 'update' }, orderBy: { createdAt: 'asc' } });
    expect((log?.after as { isDemo?: boolean }).isDemo).toBe(true);
  });
});

describe('getting ready', () => {
  it('only the Super Administrator sees it', async () => {
    expect((await as(hr).get('/getting-ready')).status).toBe(403);
    expect((await as(platform).get('/getting-ready')).status).toBe(403);
  });

  it('a new company starts with everything still to do', async () => {
    const r = await ready();
    expect(r.show).toBe(true);
    // t_lv_hr is an active user other than the Super Administrator.
    expect(r.done).toEqual({ profile: false, projects: false, sites: false, timekeepers: false, users: true, employees: false, holidays: false, backup: false });
  });

  it('each line ticks itself from the company\'s records', async () => {
    const t = L.company.id;
    await admin.company.update({ where: { id: t }, data: { address: 'Mall Road, Lahore', phone: '042-0000000' } });
    const status = await admin.listItem.create({ data: { tenantId: t, kind: 'project_status', code: 'ACTIVE', name: 'Active' } });
    const project = await admin.project.create({ data: { tenantId: t, code: 'P1', name: 'Project 1', statusId: status.id, startDate: new Date('2026-01-01') } });
    const site = await admin.site.create({ data: { tenantId: t, code: 'S1', name: 'Site 1', projectId: project.id } });
    let r = await ready();
    expect(r.done).toMatchObject({ profile: true, projects: true, sites: true, timekeepers: false });

    await admin.sitePerson.create({ data: { tenantId: t, siteId: site.id, role: 'timekeeper', name: 'Keeper', fromDate: new Date('2026-01-01') } });
    // A site that is switched off needs no timekeeper.
    await admin.site.create({ data: { tenantId: t, code: 'S2', name: 'Old site', projectId: project.id, isActive: false } });
    const year = new Date().getUTCFullYear();
    await admin.publicHoliday.create({ data: { tenantId: t, name: 'Test Day', fromDate: new Date(`${year}-03-23`), toDate: new Date(`${year}-03-23`) } });
    expect((await as(boss).post('/backups')).status).toBe(201);
    r = await ready();
    expect(r.done).toMatchObject({ timekeepers: true, holidays: true, backup: true, employees: false });
  });

  it('can be hidden and shown again; the same switch is on the Company page', async () => {
    const hidden = await as(boss).put('/getting-ready', { show: false });
    expect(hidden.body.data.show).toBe(false);
    expect((await as(boss).get('/company')).body.data.settings.showGettingReady).toBe(false);
    expect((await as(boss).get('/company')).body.data.editable).toContain('showGettingReady');
    expect((await as(boss).put('/getting-ready', { show: true })).body.data.show).toBe(true);
    expect((await as(boss).put('/getting-ready', { show: 'yes' })).status).toBe(400);
  });

  it('another company sees only its own; a demo company gets no list', async () => {
    const demo = await ready(demoBoss);
    expect(demo.done).toMatchObject({ profile: false, projects: false, holidays: false, backup: false });
    expect(demo.show).toBe(false); // a demo company is never going live
  });
});
