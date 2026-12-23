import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, rolePermissions, todayIn, type DailyCost, type HrDashboard, type Sheet } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

// Acceptance test 10: attendance entered at several sites gives the right daily workforce cost, site by site, per project and for
// the company, on the Daily Cost report and on the HR dashboard alike. Timekeepers enter today's sheets; HR approves the overtime.
//
// Project P1 (Housing)
//   S01: Aslam  labor 1,500 present + 2 h overtime   1,500.00 (+ 562.50 once approved: 1,500 ÷ 8 × 1.5 × 2)
//        Bashir labor 1,200 half day                  600.00
//        Nadia  staff 60,000 present                 2,000.00 (60,000 ÷ 30, staff.divisor)
//   S02: Danish labor 1,300 present                 1,300.00
//        Ejaz   labor 1,400 absent                       0.00
// Project P2 (Motorway)
//   S03: Faisal labor 1,600 present                 1,600.00
//        Gul    staff 45,000 present                 1,500.00
// Company: 8,500.00 before the overtime is approved, 9,062.50 after.

const app = createApp();
const PW = 'Ac#12345';
const today = todayIn('Asia/Karachi');
const call = (auth: string) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth),
  put: (p: string, b: object) => request(app).put(`/api/v1${p}`).set('Authorization', auth).send(b),
  post: (p: string, b: object = {}) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b),
});
type Client = ReturnType<typeof call>;
const data = <T>(r: request.Response) => { if (r.status >= 300) throw new Error(`${r.status}: ${r.body.error?.message}`); return r.body.data as T; };
let tenantId = '', hr: Client;
const S: Record<string, string> = {};
const site: Record<string, { id: string; keeper: Client }> = {};
const P: Record<string, string> = {};
type Mark = { code: string; overtime?: number };
const people: [string, string, 'labor' | 'staff', number, Mark][] = [
  ['S01', 'Aslam', 'labor', 1500, { code: 'P', overtime: 2 }], ['S01', 'Bashir', 'labor', 1200, { code: 'HD' }], ['S01', 'Nadia', 'staff', 60000, { code: 'P' }],
  ['S02', 'Danish', 'labor', 1300, { code: 'P' }], ['S02', 'Ejaz', 'labor', 1400, { code: 'A' }],
  ['S03', 'Faisal', 'labor', 1600, { code: 'P' }], ['S03', 'Gul', 'staff', 45000, { code: 'P' }],
];

beforeAll(async () => {
  const co = await makeCompany('T_ACC10', MODULE_KEYS);
  tenantId = co.company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId } })) S[s.code] = s.id;
  const mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation' } })).id;
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  P.P1 = (await admin.project.create({ data: { tenantId, code: 'P1', name: 'Housing', statusId } })).id;
  P.P2 = (await admin.project.create({ data: { tenantId, code: 'P2', name: 'Motorway', statusId } })).id;
  const from = new Date('2026-01-01');
  for (const [i, [code, projectId]] of ([['S01', P.P1], ['S02', P.P1], ['S03', P.P2]] as const).entries()) {
    const s = await admin.site.create({ data: { tenantId, projectId: projectId!, code, name: `Site ${code}` } });
    const u = await makeUser(`t_acc10_keeper${i}`, PW, 'user', tenantId);
    await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: s.id, permissions: rolePermissions('timekeeper', MODULE_KEYS) } });
    await admin.sitePerson.create({ data: { tenantId, siteId: s.id, role: 'timekeeper', userId: u.id, name: `Keeper ${code}`, fromDate: from } });
    site[code] = { id: s.id, keeper: call(await signIn(app, `t_acc10_keeper${i}`, PW)) };
  }
  for (const [code, name, category, pay] of people) {
    await admin.employee.create({ data: {
      tenantId, number: `${category === 'labor' ? 'L' : 'S'}-${name}`, category, name, designationId: mason, joiningDate: from,
      assignments: { create: [{ siteId: site[code]!.id, fromDate: from }] }, pay: { create: [{ fromDate: from, amount: pay, setBy: 'Test' }] },
    } });
  }
  const h = await makeUser('t_acc10_hr', PW, 'user', tenantId);
  for (const s of Object.values(site)) await admin.userSite.create({ data: { tenantId, userId: h.id, siteId: s.id, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  hr = call(await signIn(app, 't_acc10_hr', PW));
}, 120_000);
afterAll(async () => { await dropCompany('T_ACC10'); await admin.$disconnect(); });

const cost = async (q = '') => data<DailyCost>(await hr.get(`/reports/daily-cost?from=${today}&to=${today}${q}`));
const cents = (n: number) => Math.round(n * 100);
const sum = (rows: DailyCost['rows'], k: 'cost' | 'basic' | 'overtime' = 'cost') => rows.reduce((s, r) => s + cents(r[k]), 0) / 100;
const at = (rows: DailyCost['rows'], code: string) => sum(rows.filter((r) => r.site.code === code));

describe('daily cost at several sites (acceptance test 10)', () => {
  it('each timekeeper enters and sends their own site\'s sheets', async () => {
    for (const [code, s] of Object.entries(site)) {
      for (const category of ['labor', 'staff'] as const) {
        const mine = people.filter((p) => p[0] === code && p[2] === category);
        if (!mine.length) continue;
        const sheet = data<Sheet>(await s.keeper.get(`/attendance/register?siteId=${s.id}&date=${today}&category=${category}`));
        const entries = sheet.people.map((p) => {
          const m = mine.find((x) => x[1] === p.name)![4];
          return { employeeId: p.id, statusId: S[m.code]!, ...(m.overtime ? { overtime: m.overtime } : {}) };
        });
        data(await s.keeper.put('/attendance/register', { siteId: s.id, date: today, category, version: sheet.version, submit: true, entries }));
      }
    }
  });

  it('the cost of each site, project and the company, with overtime still waiting left out', async () => {
    const { rows } = await cost();
    expect([at(rows, 'S01'), at(rows, 'S02'), at(rows, 'S03')]).toEqual([4100, 1300, 3100]);
    expect(sum(rows)).toBe(8500);
    expect(sum(rows.filter((r) => r.project?.code === 'P1'))).toBe(5400);
    expect(sum((await cost(`&projectId=${P.P2}`)).rows)).toBe(3100);
    const s1 = rows.filter((r) => r.site.code === 'S01');
    expect(s1.find((r) => r.category === 'labor')).toMatchObject({ present: 1, half: 1, absent: 0, basic: 2100, overtime: 0 });
    expect(s1.find((r) => r.category === 'staff')).toMatchObject({ present: 1, basic: 2000 });
    expect(rows.find((r) => r.site.code === 'S02')).toMatchObject({ present: 1, absent: 1, cost: 1300 });
  });

  it('once HR approves the overtime it counts: 9,062.50, the same on the HR dashboard', async () => {
    const waiting = (data<{ rows: { id: string; mark: { overtime: number } }[] }>(await hr.get('/attendance/overtime?status=pending'))).rows;
    expect(waiting).toHaveLength(1);
    data(await hr.post('/attendance/overtime/decide', { items: waiting.map((r) => ({ id: r.id, overtime: r.mark.overtime })), approve: true }));
    const { rows } = await cost();
    expect(at(rows, 'S01')).toBe(4662.5);
    expect(sum(rows, 'overtime')).toBe(562.5);
    expect(sum(rows)).toBe(9062.5);
    const d = data<HrDashboard>(await hr.get(`/reports/dashboard?date=${today}`));
    expect(d.cost).toMatchObject({ labor: 5000, staff: 3500, overtime: 562.5, total: 9062.5 });
    // Present counts everyone at work, the half day too.
    expect(d.counts).toMatchObject({ projects: 2, sites: 3, labor: 5, staff: 2, present: 6, absent: 1 });
    expect(Object.fromEntries(d.sites.map((s) => [s.code, s.cost]))).toEqual({ S01: 4662.5, S02: 1300, S03: 3100 });
  });
});
