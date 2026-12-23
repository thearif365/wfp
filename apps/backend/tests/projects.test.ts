import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

const app = createApp();
// Backup files of this test go to a throw-away folder.
process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-test-'));
const PW = 'Pj#12345';
const api = '/api/v1';
const call = (auth: string) => ({
  get: (p: string) => request(app).get(api + p).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(api + p).set('Authorization', auth).send(b),
  put: (p: string, b: object) => request(app).put(api + p).set('Authorization', auth).send(b),
  del: (p: string) => request(app).delete(api + p).set('Authorization', auth),
});
type Client = ReturnType<typeof call>;

let co: Awaited<ReturnType<typeof makeCompany>>;
let boss: Client, hr: Client, keeper: Client, stranger: Client;
let hrId = '', keeperId = '', status = '';
let project = '', siteA = '', siteB = '';

beforeAll(async () => {
  co = await makeCompany('T_PRJ', MODULE_KEYS);
  const other = await makeCompany('T_PRJ2', MODULE_KEYS);
  for (const c of [co, other]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  await makeUser('t_prj_boss', PW, 'company_owner', co.company.id);
  hrId = (await makeUser('t_prj_hr', PW, 'user', co.company.id)).id;
  keeperId = (await makeUser('t_prj_keeper', PW, 'user', co.company.id)).id;
  await makeUser('t_prj_other', PW, 'company_owner', other.company.id);
  await admin.userSite.create({ data: { tenantId: co.company.id, userId: hrId, siteId: co.site.id, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  await admin.user.update({ where: { id: hrId }, data: { newSites: true } });
  [boss, hr, keeper, stranger] = (await Promise.all(['boss', 'hr', 'keeper', 'other'].map((u) => signIn(app, `t_prj_${u}`, PW)))).map(call);
  status = (await admin.listItem.findFirstOrThrow({ where: { tenantId: co.company.id, kind: 'project_status', code: 'ACTIVE' } })).id;
});
afterAll(async () => {
  await dropCompany('T_PRJ'); // also proves a company with projects, sites and people can be removed
  await dropCompany('T_PRJ2');
  await admin.$disconnect();
  fs.rmSync(process.env.BACKUP_DIR!, { recursive: true, force: true });
});

const siteBody = (code: string, more: object = {}) => ({ code, name: `Site ${code}`, projectId: project, ...more });

describe('projects and sites', () => {
  it('a project is added, and wrong values are refused in plain words', async () => {
    const r = await boss.post('/projects', { code: 'canal', name: 'Canal Road', statusId: status, startDate: '2026-01-01', endDate: '2027-01-01' });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ code: 'CANAL', startDate: '2026-01-01', status: { name: 'Active' } });
    project = r.body.data.id;
    for (const [body, words] of [
      [{ code: 'CANAL', name: 'Again', statusId: status }, /already used/],
      [{ code: 'X', name: 'X', statusId: status, startDate: '2026-02-01', endDate: '2026-01-01' }, /before the start/],
      [{ code: 'X', name: 'X', statusId: co.site.id }, /status from the list/],
    ] as const) {
      const bad = await boss.post('/projects', body);
      expect(bad.status).toBe(400);
      expect(bad.body.error.message).toMatch(words);
    }
  });

  it('a site needs a project; people marked for new sites get their rights there, others do not', async () => {
    expect((await boss.post('/sites', { code: 'A', name: 'A' })).body.error.message).toMatch(/Pick the project/);
    const a = await boss.post('/sites', siteBody('A'));
    expect(a.status).toBe(201);
    siteA = a.body.data.id;
    const rights = await admin.userSite.findMany({ where: { siteId: siteA } });
    expect(rights.map((x) => x.userId)).toEqual([hrId]);
    expect(rights[0].permissions.sort()).toEqual(rolePermissions('hr-manager', MODULE_KEYS).sort());
    // Only rights held in EVERY site are carried on.
    await admin.userSite.update({ where: { userId_siteId: { userId: hrId, siteId: siteA } }, data: { permissions: ['projects.view', 'projects.edit', 'projects.change'] } });
    siteB = (await hr.post('/sites', siteBody('B'))).body.data.id;
    expect((await admin.userSite.findFirstOrThrow({ where: { siteId: siteB } })).permissions.sort()).toEqual(['projects.change', 'projects.edit', 'projects.view']);
  });

  it('the Head Office is its own location and stays', async () => {
    const head = (await boss.get('/sites')).body.data[0];
    expect(head).toMatchObject({ id: co.site.id, kind: 'head_office', projectId: null, mayDelete: false });
    expect((await boss.put(`/sites/${co.site.id}`, { code: 'HO', name: 'Head Office', isActive: false })).status).toBe(400);
    expect((await boss.del(`/sites/${co.site.id}`)).status).toBe(409);
    expect((await boss.put(`/sites/${co.site.id}`, { code: 'HO', name: 'Head Office', projectId: project })).body.data.projectId).toBeNull();
    // The database refuses it too.
    await expect(admin.site.create({ data: { tenantId: co.company.id, code: 'H2', name: 'Second', kind: 'head_office' } })).rejects.toThrow();
    await expect(admin.site.create({ data: { tenantId: co.company.id, code: 'N', name: 'No project' } })).rejects.toThrow();
  });

  it('who runs a site is kept with dates, and a replaced person stays in the history', async () => {
    const put = (people: object[]) => boss.put(`/sites/${siteA}`, siteBody('A', { people }));
    expect((await put([{ role: 'timekeeper', name: 'No sign-in' }])).body.error.message).toMatch(/needs a sign-in/);
    expect((await put([{ role: 'manager' }])).body.error.message).toMatch(/name for each person/);
    expect((await put([{ role: 'manager', name: 'Ali' }, { role: 'manager', name: 'ali' }])).body.error.message).toMatch(/twice/);
    const first = await put([{ role: 'manager', name: 'Made-up Manager', phone: '0300', fromDate: '2026-01-05' }, { role: 'timekeeper', userId: keeperId, fromDate: '2026-01-05' }]);
    expect(first.status).toBe(200);
    const mgr = first.body.data.people.find((p: { role: string }) => p.role === 'manager');
    const tk = first.body.data.people.find((p: { role: string }) => p.role === 'timekeeper');
    expect(tk.name).toBe('Test t_prj_keeper');
    // Someone else takes over as manager; the timekeeper stays as they were.
    await put([{ ...mgr, userId: hrId, name: null }, tk]);
    const people = (await boss.get('/sites')).body.data.find((s: { id: string }) => s.id === siteA).people;
    const managers = people.filter((p: { role: string }) => p.role === 'manager');
    expect(managers).toHaveLength(2);
    expect(managers[0]).toMatchObject({ name: 'Made-up Manager', fromDate: '2026-01-05' });
    expect(managers[0].toDate).toBeTruthy();
    expect(managers[1]).toMatchObject({ userId: hrId, toDate: null });
    expect(managers[1].fromDate > managers[0].toDate).toBe(true);
    expect(people.find((p: { id: string }) => p.id === tk.id)).toMatchObject({ fromDate: '2026-01-05', toDate: null });
    // Leaving people out of the request changes nobody.
    await boss.put(`/sites/${siteA}`, siteBody('A'));
    expect((await boss.get('/sites')).body.data.find((s: { id: string }) => s.id === siteA).people).toHaveLength(3);
  });

  it('naming a timekeeper gives no rights by itself; only the Super Administrator can add them', async () => {
    const tkOf = async () => (await boss.get('/sites')).body.data.find((s: { id: string }) => s.id === siteA).people.find((p: { role: string }) => p.role === 'timekeeper');
    const tk = await tkOf();
    expect(tk.needsRights).toBe(true);
    expect((await hr.post(`/sites/${siteA}/people/${tk.id}/rights`)).status).toBe(403);
    expect((await boss.post(`/sites/${siteA}/people/${tk.id}/rights`)).status).toBe(200);
    expect((await tkOf()).needsRights).toBe(false);
    expect((await admin.userSite.findFirstOrThrow({ where: { userId: keeperId } })).siteId).toBe(siteA);
  });

  it('a timekeeper has no access to projects and sites', async () => {
    for (const r of [await keeper.get('/projects'), await keeper.get('/sites'), await keeper.get('/sites/people-options'), await keeper.post('/projects', { code: 'K', name: 'K', statusId: status }), await keeper.put(`/sites/${siteA}`, siteBody('A')), await keeper.del(`/sites/${siteA}`)]) expect(r.status).toBe(403);
    expect((await keeper.get('/search?q=canal')).body.data).toEqual([]);
  });

  it('a person limited to one site sees and changes only that site', async () => {
    await admin.userSite.deleteMany({ where: { userId: hrId } });
    await admin.userSite.create({ data: { tenantId: co.company.id, userId: hrId, siteId: siteA, permissions: ['projects.view', 'projects.edit', 'projects.change', 'projects.delete'] } });
    expect((await hr.get('/sites')).body.data.map((s: { id: string }) => s.id)).toEqual([siteA]);
    expect((await hr.get('/projects')).body.data[0]).toMatchObject({ id: project, siteCount: 1, mayChange: false });
    expect((await hr.put(`/sites/${siteB}`, siteBody('B'))).status).toBe(404);
    expect((await hr.del(`/sites/${siteB}`)).status).toBe(404);
    expect((await hr.put(`/projects/${project}`, { code: 'CANAL', name: 'Renamed', statusId: status })).status).toBe(403);
    // Seeing a project through one of its sites is not the right to add a site to it (Phase 10 security check).
    expect((await hr.get('/projects')).body.data[0]).toMatchObject({ mayAddSite: false });
    const added = await hr.post('/sites', siteBody('NEW'));
    expect(added.status).toBe(403);
    expect(added.body.error.message).toMatch(/only look at that project/);
    expect((await hr.get('/search?q=site')).body.data.map((h: { id: string }) => h.id)).toEqual([siteA]);
  });

  it('another company sees nothing and can change nothing', async () => {
    expect((await stranger.get('/projects')).body.data).toEqual([]);
    expect((await stranger.put(`/projects/${project}`, { code: 'X', name: 'X', statusId: status })).status).toBe(404);
    expect((await stranger.put(`/sites/${siteA}`, siteBody('A'))).status).toBe(404);
    // Nor can a site be tied to another company's project, even with the table owner's rights.
    const other = await admin.company.findUniqueOrThrow({ where: { code: 'T_PRJ2' } });
    await expect(admin.site.create({ data: { tenantId: other.id, code: 'Z', name: 'Z', projectId: project } })).rejects.toThrow();
  });

  it('a switched-off site leaves the daily lists but stays on this screen', async () => {
    await boss.put(`/sites/${siteB}`, siteBody('B', { isActive: false }));
    expect((await boss.get('/auth/me')).body.data.sites.map((s: { id: string }) => s.id)).not.toContain(siteB);
    expect((await boss.get('/sites')).body.data.find((s: { id: string }) => s.id === siteB).isActive).toBe(false);
  });

  it('a backup brings back projects, sites, people and rights exactly', async () => {
    const all = async () => ({ projects: (await boss.get('/projects')).body.data, sites: (await boss.get('/sites')).body.data });
    const before = await all();
    const made = await boss.post('/backups');
    expect(made.status).toBe(201);
    await boss.put(`/sites/${siteA}`, siteBody('A', { name: 'Changed after the backup', people: [] }));
    await boss.post('/projects', { code: 'LATER', name: 'Later', statusId: status });
    expect((await boss.post(`/backups/${made.body.data.name}/restore?wait=true`)).status).toBe(200);
    expect(await all()).toEqual(before);
    expect((await admin.user.findUniqueOrThrow({ where: { id: hrId } })).newSites).toBe(true);
  });

  it('only unused things can be deleted', async () => {
    expect((await boss.del(`/projects/${project}`)).body.error.message).toMatch(/has sites/);
    expect((await boss.del(`/sites/${siteA}`)).body.error.message).toMatch(/history of people/);
    expect((await boss.del(`/sites/${siteB}`)).status).toBe(200);
    expect((await boss.del(`/users/${keeperId}`)).body.error.message).toMatch(/named as running a site/);
    expect((await boss.del(`/lists/project_status/${status}`)).status).toBe(409);
    const empty = (await boss.post('/projects', { code: 'E', name: 'Empty', statusId: status })).body.data.id;
    expect((await boss.del(`/projects/${empty}`)).status).toBe(200);
  });
});
