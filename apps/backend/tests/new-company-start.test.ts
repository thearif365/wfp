import { randomUUID } from 'node:crypto';
import { MODULE_KEYS } from '@wfp/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

/**
 * Answers as business rules, part 2: how a demo company is marked (demoMark) and how a new company starts
 * (newCompanyStart: empty with "Getting ready", a copy of another company's setup, or empty only). Both are set by the platform owner.
 */
const app = createApp();
const PW = 'Nc#12345';
const api = '/api/v1';
const NEW = ['T_NCE', 'T_NCK', 'T_NCC', 'T_NCD'];
let S: Awaited<ReturnType<typeof makeCompany>>, D: Awaited<ReturnType<typeof makeCompany>>;
let platform = '', demoBoss = '', srcBoss = '';
const kept: { key: string; value: unknown }[] = [];
const as = (auth: string) => ({
  get: (p: string) => request(app).get(api + p).set('Authorization', auth),
  post: (p: string, b: object = {}) => request(app).post(api + p).set('Authorization', auth).send(b),
  put: (p: string, b: object) => request(app).put(api + p).set('Authorization', auth).send(b),
});
const setPlatform = (key: string, value: string) => admin.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
const add = (code: string, extra: object = {}) => as(platform).post('/platform/companies', {
  code, name: `Test ${code}`, enabledModules: [], owner: { loginId: `t_nc_${code.toLowerCase()}`, name: 'New Boss', password: PW }, ...extra,
});

beforeAll(async () => {
  for (const key of ['demoMark', 'newCompanyStart']) {
    const row = await admin.platformSetting.findUnique({ where: { key } });
    if (row) kept.push({ key, value: row.value });
  }
  await admin.platformSetting.deleteMany({ where: { key: { in: ['demoMark', 'newCompanyStart'] } } });
  S = await makeCompany('T_NCSRC', MODULE_KEYS);
  D = await makeCompany('T_NCDEMO', MODULE_KEYS);
  await admin.company.update({ where: { id: D.company.id }, data: { isDemo: true } });
  await makeUser('t_nc_platform', PW, 'platform_owner');
  await makeUser('t_nc_demo', PW, 'company_owner', D.company.id);
  const src = await makeUser('t_nc_src', PW, 'company_owner', S.company.id);
  [platform, demoBoss, srcBoss] = await Promise.all(['t_nc_platform', 't_nc_demo', 't_nc_src'].map((u) => signIn(app, u, PW)));

  // The source company's setup, and records that must never be copied.
  const t = S.company.id;
  const year = new Date().getUTCFullYear();
  const status = await admin.listItem.create({ data: { tenantId: t, kind: 'project_status', code: 'ACTIVE', name: 'Active' } });
  const mason = await admin.listItem.create({ data: { tenantId: t, kind: 'designation', code: 'MASON', name: 'Head Mason', extra: { category: 'labor' } } });
  await admin.attendanceStatus.create({ data: { tenantId: t, code: 'P', name: 'Present here', meaning: 'present' } });
  await admin.docSeries.create({ data: { tenantId: t, code: 'TR', name: 'Transfer', prefix: 'MOVE', format: '{PREFIX}-{SEQ}', padding: 3 } });
  const project = await admin.project.create({ data: { tenantId: t, code: 'P1', name: 'Project 1', statusId: status.id, startDate: new Date('2026-01-01') } });
  const site = await admin.site.create({ data: { tenantId: t, code: 'S1', name: 'Site 1', projectId: project.id } });
  const rule = (extra: object, value: object) => admin.rule.create({ data: {
    tenantId: t, key: 'hours.standard', value, before: { hours: 8 }, fromDate: new Date('2026-01-01'), status: 'active', reason: 'Test', createdBy: 'Boss', createdById: src.id, ...extra,
  } });
  await rule({}, { hours: 9 });
  await rule({ siteId: site.id }, { hours: 10 }); // one site: not copied
  await rule({ fromDate: new Date('2020-01-01'), toDate: new Date('2020-12-31'), category: 'staff' }, { hours: 7 }); // ended: not copied
  await admin.publicHoliday.create({ data: { tenantId: t, name: 'Test Day', fromDate: new Date(`${year}-12-25`), toDate: new Date(`${year}-12-25`) } });
  await admin.publicHoliday.create({ data: { tenantId: t, name: 'Old Day', fromDate: new Date('2020-03-23'), toDate: new Date('2020-03-23') } });
  await admin.publicHoliday.create({ data: { tenantId: t, name: 'Site Day', fromDate: new Date(`${year}-12-26`), toDate: new Date(`${year}-12-26`), siteId: site.id } });
  await admin.companySetting.createMany({ data: [
    { tenantId: t, key: 'notifyOptOut', value: 'no' }, { tenantId: t, key: 'showGettingReady', value: false }, { tenantId: t, key: 'currency', value: 'USD' },
  ] });
  await admin.employee.create({ data: {
    tenantId: t, number: 'L-001', category: 'labor', name: 'Test Worker', designationId: mason.id, joiningDate: new Date('2026-01-01'),
    assignments: { create: [{ siteId: site.id, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: 1500, setBy: 'Test' }] },
  } });
});
afterAll(async () => {
  for (const c of [...NEW, 'T_NCSRC', 'T_NCDEMO']) await dropCompany(c);
  await admin.user.deleteMany({ where: { loginId: { in: ['t_nc_platform', 't_nc_demo', 't_nc_src', ...NEW.map((c) => `t_nc_${c.toLowerCase()}`)] } } });
  await admin.platformSetting.deleteMany({ where: { key: { in: ['demoMark', 'newCompanyStart'] } } });
  for (const k of kept) await admin.platformSetting.create({ data: { key: k.key, value: k.value as never } });
  await admin.$disconnect();
});

describe('how a demo company is marked', () => {
  const pay = () => as(demoBoss).post(`/payroll/runs/${randomUUID()}/paid`, { all: true, date: '2026-12-01' });

  it('mark and fence (the default): its payroll cannot be marked paid', async () => {
    expect((await as(demoBoss).get('/auth/me')).body.data.settings.demoMark).toBe('fence');
    const r = await pay();
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('demo_company');
  });

  it('strip only and nothing more: payroll goes on as in a live company; the screens get the choice', async () => {
    for (const mode of ['strip', 'none']) {
      await setPlatform('demoMark', mode);
      expect((await as(demoBoss).get('/auth/me')).body.data.settings.demoMark).toBe(mode);
      expect((await pay()).status).toBe(404); // the made-up run does not exist: the demo fence no longer stops it first
    }
    await admin.platformSetting.deleteMany({ where: { key: 'demoMark' } });
  });

  it('only the platform owner sets it, and only to one of its choices', async () => {
    expect((await as(platform).put('/platform/settings', { settings: { demoMark: 'maybe' } })).status).toBe(400);
    expect((await as(demoBoss).put('/company', { name: 'Test T_NCDEMO', settings: { demoMark: 'none' } })).status).toBe(400);
    const ok = await as(platform).put('/platform/settings', { settings: { demoMark: 'strip' } });
    expect(ok.status).toBe(200);
    expect((await admin.platformSetting.findUniqueOrThrow({ where: { key: 'demoMark' } })).value).toBe('strip');
    await admin.platformSetting.deleteMany({ where: { key: 'demoMark' } });
  });
});

describe('how a new company starts', () => {
  const gettingReady = async (code: string) => (await as(await signIn(app, `t_nc_${code.toLowerCase()}`, PW)).get('/getting-ready')).body.data.show as boolean;

  it('empty with "Getting ready" (the default)', async () => {
    const r = await add('T_NCK');
    expect(r.status).toBe(201);
    expect(r.body.data.start).toBe('checklist');
    expect(await gettingReady('T_NCK')).toBe(true);
  });

  it('empty only: no "Getting ready", also when the platform setting says so and the form leaves it out', async () => {
    await setPlatform('newCompanyStart', 'empty');
    const r = await add('T_NCE');
    expect(r.body.data.start).toBe('empty');
    expect(await gettingReady('T_NCE')).toBe(false);
    await admin.platformSetting.deleteMany({ where: { key: 'newCompanyStart' } });
  });

  it('copy needs a company to copy from', async () => {
    expect((await add('T_NCD', { start: 'copy' })).status).toBe(400);
    expect((await add('T_NCD', { start: 'copy', copyFrom: randomUUID() })).status).toBe(404);
    expect((await add('T_NCD', { start: 'later' })).status).toBe(400);
    expect(await admin.company.findUnique({ where: { code: 'T_NCD' } })).toBeNull();
  });

  it('copy: lists, statuses, number formats, rules in force, holidays and business rules; never people, sites or pay', async () => {
    const r = await add('T_NCC', { start: 'copy', copyFrom: S.company.id });
    expect(r.status).toBe(201);
    const t = r.body.data.id as string;
    expect(r.body.data.copied).toMatchObject({ rules: 1, holidays: 1, statuses: 1, numberFormats: 1, settings: 1 });

    const mason = await admin.listItem.findFirst({ where: { tenantId: t, kind: 'designation', code: 'MASON' } });
    expect(mason).toMatchObject({ name: 'Head Mason', extra: { category: 'labor' } });
    // The lists the source lacks still come from the defaults.
    expect(await admin.listItem.count({ where: { tenantId: t, kind: 'payment_method' } })).toBeGreaterThan(0);
    // Statuses: the source's own (it has some, so no defaults are added).
    expect((await admin.attendanceStatus.findMany({ where: { tenantId: t } })).map((s) => s.name)).toEqual(['Present here']);
    expect(await admin.docSeries.findFirst({ where: { tenantId: t, code: 'TR' } })).toMatchObject({ prefix: 'MOVE', padding: 3 });
    expect(await admin.docSeries.count({ where: { tenantId: t } })).toBeGreaterThan(1); // the other series from the defaults

    const rules = await admin.rule.findMany({ where: { tenantId: t } });
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({ key: 'hours.standard', value: { hours: 9 }, siteId: null, createdBy: 'Platform support', reason: 'Copied from Test T_NCSRC' });
    expect((await admin.publicHoliday.findMany({ where: { tenantId: t } })).map((h) => h.name)).toEqual(['Test Day']);

    const settings = Object.fromEntries((await admin.companySetting.findMany({ where: { tenantId: t } })).map((s) => [s.key, s.value]));
    expect(settings.notifyOptOut).toBe('no');
    expect(settings.showGettingReady).toBeUndefined(); // a copied company still gets "Getting ready"
    expect(settings.currency).toBeUndefined(); // the platform's settings come from the form, not the source
    expect(await gettingReady('T_NCC')).toBe(true);

    expect(await admin.employee.count({ where: { tenantId: t } })).toBe(0);
    expect(await admin.project.count({ where: { tenantId: t } })).toBe(0);
    expect((await admin.site.findMany({ where: { tenantId: t } })).map((s) => s.kind)).toEqual(['head_office']);
    expect(await admin.user.count({ where: { tenantId: t } })).toBe(1);

    const log = await admin.auditLog.findFirst({ where: { tenantId: t, action: 'copy_setup' } });
    expect(log?.after).toMatchObject({ from: S.company.id, fromName: 'Test T_NCSRC', rules: 1 });
    expect(log?.byPlatform).toBe(true);
    // The source company is as it was.
    expect(await admin.rule.count({ where: { tenantId: S.company.id } })).toBe(3);
    expect((await as(srcBoss).get('/auth/me')).status).toBe(200);
  });
});
