import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, cnicDigits, employeeStatus, formatCnic, MODULE_KEYS, rolePermissions, todayIn, typeCnic } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

const app = createApp();
process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-test-'));
const PW = 'Em#12345';
const call = (auth: string) => {
  const send = (m: 'get' | 'post' | 'put' | 'delete') => (p: string, b: object = {}) => {
    const r = request(app)[m](`/api/v1${p}`).set('Authorization', auth);
    return m === 'get' || m === 'delete' ? r : r.send(b);
  };
  return { get: send('get'), post: send('post'), put: send('put'), del: send('delete') };
};
type Client = ReturnType<typeof call>;
const today = todayIn('Asia/Karachi');
const day = (n: number) => addDays(today, n);

let tenantId = '', siteA = '', siteB = '', office = '';
let boss: Client, hr: Client, officer: Client, keeper: Client, stranger: Client;
const lists: Record<string, string> = {};
let ali = '';
const worker = (more: object = {}) => ({ category: 'labor', name: 'Made-up Ali', designationId: lists.MASON, joiningDate: day(-40), siteId: siteA, ...more });
const setRule = (key: string, value: string | number) => admin.companySetting.upsert({ where: { tenantId_key: { tenantId, key } }, create: { tenantId, key, value }, update: { value } });
const message = (r: request.Response) => r.body.error?.message as string;

beforeAll(async () => {
  const co = await makeCompany('T_EMP', MODULE_KEYS);
  const other = await makeCompany('T_EMP2', MODULE_KEYS);
  tenantId = co.company.id; office = co.site.id;
  for (const c of [co, other]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  for (const l of await admin.listItem.findMany({ where: { tenantId } })) lists[l.code] = l.id;
  const p = await admin.project.create({ data: { tenantId, code: 'P1', name: 'Project one', statusId: lists.ACTIVE! } });
  [siteA, siteB] = await Promise.all(['A', 'B'].map(async (code) => (await admin.site.create({ data: { tenantId, code, name: `Site ${code}`, projectId: p.id } })).id)) as [string, string];
  const make = async (id: string, role: string, sites: string[]) => {
    const u = await makeUser(`t_emp_${id}`, PW, 'user', tenantId);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions: rolePermissions(role, MODULE_KEYS) } });
  };
  await makeUser('t_emp_boss', PW, 'company_owner', tenantId);
  await makeUser('t_emp_other', PW, 'company_owner', other.company.id);
  await make('hr', 'hr-manager', [office, siteA, siteB]);
  await make('officer', 'hr-officer', [siteA]);
  await make('keeper', 'timekeeper', [siteA]);
  [boss, hr, officer, keeper, stranger] = (await Promise.all(['boss', 'hr', 'officer', 'keeper', 'other'].map((u) => signIn(app, `t_emp_${u}`, PW)))).map(call) as [Client, Client, Client, Client, Client];
});
afterAll(async () => {
  await dropCompany('T_EMP'); await dropCompany('T_EMP2');
  await admin.$disconnect();
  fs.rmSync(process.env.BACKUP_DIR!, { recursive: true, force: true });
});

describe('CNIC and status helpers', () => {
  it('reads a CNIC however it is typed', () => {
    expect(cnicDigits('35202-1234567-1')).toBe('3520212345671');
    expect(cnicDigits('35202 1234567 1')).toBe('3520212345671');
    for (const bad of ['35202-123456-1', '05202-1234567-1', '35202-1234567-12', '35202-12E4567-1', '']) expect(cnicDigits(bad)).toBeNull();
    expect(formatCnic('3520212345671')).toBe('35202-1234567-1');
    expect(typeCnic('35202123')).toBe('35202-123');
    expect(typeCnic('35202123456719')).toBe('35202-1234567-1');
  });
  it('works out the status from the dates; the last day still counts', () => {
    expect(employeeStatus('2026-01-01', null, '2026-01-01')).toBe('working');
    expect(employeeStatus('2026-01-02', null, '2026-01-01')).toBe('upcoming');
    expect(employeeStatus('2026-01-01', '2026-02-01', '2026-02-01')).toBe('working');
    expect(employeeStatus('2026-01-01', '2026-02-01', '2026-02-02')).toBe('left');
  });
});

describe('adding people', () => {
  it('gives numbers by itself, one series for labor and one for staff', async () => {
    expect((await hr.get('/employees/next-number?category=labor')).body.data.number).toBe('L-0001');
    const r = await hr.post('/employees', worker({ cnic: '35202-1234567-1', phone: '0300-1112223', pay: '1,500', bankName: 'Demo Bank', accountNumber: 'PK00-1', paymentMethodId: lists.BANK }));
    expect(r.status).toBe(201);
    ali = r.body.data.id;
    expect(r.body.data).toMatchObject({
      number: 'L-0001', status: 'working', cnic: '3520212345671', designation: { name: 'Mason' }, site: { name: 'Site A' }, pay: { amount: 1500, fromDate: day(-40) },
      bankName: 'Demo Bank', sites: [{ site: 'Site A', fromDate: day(-40), toDate: null }], payHistory: [{ amount: 1500, setBy: 'Test t_emp_hr' }],
    });
    const s = await hr.post('/employees', worker({ category: 'staff', name: 'Made-up Sara', cnic: '3520212345672', designationId: lists.ACCOUNTANT, departmentId: lists.ACC, siteId: office, pay: 60000 }));
    expect(s.body.data).toMatchObject({ number: 'S-0001', department: { name: 'Accounts' }, pay: { amount: 60000 } });
  });

  it('a number typed by hand is kept once, and the next automatic one steps over it', async () => {
    expect((await hr.post('/employees', worker({ name: 'Typed', number: 'l-0002', cnic: '3520212345673' }))).body.data.number).toBe('L-0002');
    expect(message(await hr.post('/employees', worker({ number: 'L-0002', cnic: '3520212345674' })))).toMatch(/already used/);
    expect((await hr.get('/employees/next-number?category=labor')).body.data.number).toBe('L-0003');
    expect((await hr.post('/employees', worker({ name: 'Third', cnic: '3520212345674', siteId: siteB }))).body.data.number).toBe('L-0003');
  });

  it('ten people saved at the same moment get ten different numbers', async () => {
    const all = await Promise.all(Array.from({ length: 10 }, (_, i) => hr.post('/employees', worker({ name: `Crowd ${i}`, cnic: `37405000000${10 + i}`, siteId: siteB }))));
    expect(all.map((r) => r.status)).toEqual(Array(10).fill(201));
    expect(new Set(all.map((r) => r.body.data.number)).size).toBe(10);
  });

  it('follows the number settings', async () => {
    await setRule('employeePrefixStaff', 'TC'); await setRule('employeeNumberDigits', 5);
    expect((await hr.get('/employees/next-number?category=staff')).body.data.number).toBe('TC-00002');
    await setRule('employeePrefixStaff', ''); await setRule('employeeNumberDigits', 4);
    expect((await hr.get('/employees/next-number?category=staff')).body.data.number).toBe('0002');
    await setRule('employeePrefixStaff', 'S');
    expect((await boss.put('/company', { name: 'Test T_EMP', settings: { employeePrefixLabor: 'bad prefix!' } })).status).toBe(400);
  });

  it('refuses wrong values in plain words', async () => {
    for (const [more, words] of [
      [{ cnic: '123' }, /13 digits/], [{ cnic: '' }, /Enter the CNIC/], [{ cnic: '3520212345671' }, /Made-up Ali \(L-0001, Labor, Site A\), who still works/],
      [{ cnic: '3520299999991', designationId: lists.ACCOUNTANT }, /designation from the list/], // an accountant is staff
      [{ cnic: '3520299999991', departmentId: lists.MASON }, /department from the list/],
      [{ cnic: '3520299999991', pay: 0 }, /above 0/], [{ cnic: '3520299999991', pay: -5 }, /above 0/],
    ] as const) {
      const r = await hr.post('/employees', worker(more));
      expect(r.status, JSON.stringify(more)).toBeGreaterThanOrEqual(400);
      expect(message(r)).toMatch(words);
    }
    expect((await hr.post('/employees', worker({ cnic: '3520299999991', phone: 'call me' }))).body.error.details.phone[0]).toMatch(/digits only/);
  });

  it('the CNIC rule: everyone, staff only, or nobody', async () => {
    const staff = { category: 'staff', designationId: lists.ENGINEER };
    await setRule('cnicRequired', 'staff');
    const free = await hr.post('/employees', worker({ name: 'No card' }));
    expect(free.status).toBe(201);
    expect((await hr.post('/employees', worker({ name: 'No card too' }))).status).toBe(201); // two without a number do not clash
    expect(message(await hr.post('/employees', worker(staff)))).toMatch(/Enter the CNIC/);
    await setRule('cnicRequired', 'nobody');
    expect((await hr.post('/employees', worker({ ...staff, name: 'Staff no card' }))).status).toBe(201);
    expect(message(await hr.post('/employees', worker({ cnic: '12' })))).toMatch(/13 digits/); // typed in, still checked
    await setRule('cnicRequired', 'everyone');
    expect(message(await hr.put(`/employees/${free.body.data.id}`, worker({ name: 'No card' })))).toMatch(/Enter the CNIC/);
  });

  it('the database itself refuses a second working record with the same CNIC, and two sites on one day', async () => {
    await expect(admin.employee.create({ data: { tenantId, number: 'X1', category: 'labor', name: 'Copy', cnic: '3520212345671', designationId: lists.MASON!, joiningDate: new Date('2026-01-01') } })).rejects.toThrow();
    await expect(admin.assignment.create({ data: { tenantId, employeeId: ali, siteId: siteB, fromDate: new Date(day(-1)) } })).rejects.toThrow(/assignments_no_overlap/);
  });
});

describe('who sees what', () => {
  it('a timekeeper sees the people of their site, without wages or bank details', async () => {
    const list = (await keeper.get('/employees')).body.data;
    expect(list.rows.map((r: { name: string }) => r.name)).toContain('Made-up Ali');
    expect(new Set(list.rows.map((r: { site: { name: string } }) => r.site.name))).toEqual(new Set(['Site A']));
    const one = await keeper.get(`/employees/${ali}`);
    for (const key of ['pay', 'payHistory', 'bankName', 'accountNumber', 'paymentMethod']) expect(one.body.data).not.toHaveProperty(key);
    expect(JSON.stringify([list, one.body])).not.toMatch(/1500|Demo Bank|PK00-1/);
    expect(one.body.data).toMatchObject({ mayChange: false, mayDelete: false, maySetPay: false });
    expect((await keeper.post('/employees', worker({ cnic: '3520299999991' }))).status).toBe(403);
    expect((await keeper.post(`/employees/${ali}/pay`, { fromDate: today, amount: 2000, reason: 'x' })).status).toBe(403);
    expect((await keeper.post(`/employees/${ali}/leave`, { lastDay: today })).status).toBe(403);
  });

  it('an HR officer adds people but cannot set the wage', async () => {
    expect((await officer.post('/employees', worker({ cnic: '3520211111111', pay: 1000 }))).status).toBe(403);
    const r = await officer.post('/employees', worker({ name: 'By officer', cnic: '3520211111111' }));
    expect(r.body.data).toMatchObject({ pay: null, maySetPay: false, mayChange: true });
    expect((await officer.post(`/employees/${r.body.data.id}/pay`, { fromDate: day(-40), amount: 1000 })).status).toBe(403);
    // HR fills it in later, from the joining date.
    expect((await hr.post(`/employees/${r.body.data.id}/pay`, { fromDate: day(-40), amount: 1000 })).body.data.pay.amount).toBe(1000);
  });

  it('someone who may change people but not see wages cannot wipe the bank details', async () => {
    const u = await admin.user.findUniqueOrThrow({ where: { loginId: 't_emp_officer' } });
    const where = { userId_siteId: { userId: u.id, siteId: siteA } };
    const had = (await admin.userSite.findUniqueOrThrow({ where })).permissions;
    await admin.userSite.update({ where, data: { permissions: had.filter((p) => p !== 'wages.view') } });
    expect((await officer.put(`/employees/${ali}`, worker({ name: 'Made-up Ali Raza', cnic: '3520212345671', phone: '0300-1112223', bankName: 'Other Bank' }))).status).toBe(200);
    await admin.userSite.update({ where, data: { permissions: had } });
    expect((await hr.get(`/employees/${ali}`)).body.data).toMatchObject({ name: 'Made-up Ali Raza', bankName: 'Demo Bank', accountNumber: 'PK00-1' });
  });

  it('another company sees nothing and cannot use its records', async () => {
    expect((await stranger.get('/employees?status=all')).body.data).toMatchObject({ total: 0, rows: [] });
    expect((await stranger.get(`/employees/${ali}`)).status).toBe(404);
    expect((await stranger.post('/employees', worker({ cnic: '3520299999991' }))).status).toBe(400);
  });
});

describe('finding people', () => {
  it('by name, number, CNIC and phone, however they are typed', async () => {
    for (const q of ['ali raza', 'l-0001', '35202-1234567-1', '3520212345671', '1234567 1', '03001112223', '0300 1112']) {
      expect((await hr.get(`/employees?q=${encodeURIComponent(q)}`)).body.data.rows.map((r: { id: string }) => r.id), q).toContain(ali);
    }
    for (const q of ['%', '_', "'; drop"]) expect((await hr.get(`/employees?q=${encodeURIComponent(q)}`)).body.data.total, q).toBe(0);
    const hit = (await hr.get('/search?q=ali raza')).body.data.find((x: { type: string }) => x.type === 'employee');
    expect(hit).toMatchObject({ title: 'Made-up Ali Raza', subtitle: 'L-0001 · Mason · Site A', link: `/employees/labor?open=${ali}` });
  });

  it('by category, site, project and designation, page by page', async () => {
    const list = async (q: string) => (await hr.get(`/employees?${q}`)).body.data;
    const all = await list('status=all&pageSize=500');
    expect((await list('category=staff')).rows.every((r: { category: string }) => r.category === 'staff')).toBe(true);
    expect((await list(`siteId=${siteB}`)).total).toBe(11);
    const project = (await admin.site.findUniqueOrThrow({ where: { id: siteA } })).projectId;
    expect((await list(`projectId=${project}`)).total).toBe(all.rows.filter((r: { site: { id: string } }) => r.site.id !== office).length);
    expect((await list(`designationId=${lists.ACCOUNTANT}`)).rows.map((r: { name: string }) => r.name)).toEqual(['Made-up Sara']);
    const pages = [await list('status=all&pageSize=7&page=1'), await list('status=all&pageSize=7&page=2')];
    expect(pages.flatMap((p) => p.rows.map((r: { id: string }) => r.id))).toEqual(all.rows.slice(0, 14).map((r: { id: string }) => r.id));
  });
});

describe('wages over time', () => {
  it('a new wage starts on its date; earlier days keep the old one', async () => {
    expect(message(await hr.post(`/employees/${ali}/pay`, { fromDate: day(10), amount: 1800 }))).toMatch(/reason/);
    const later = await hr.post(`/employees/${ali}/pay`, { fromDate: day(10), amount: 1800, reason: 'Yearly raise' });
    expect(later.body.data.pay).toEqual({ amount: 1500, fromDate: day(-40) }); // not yet in force
    expect(later.body.data.payHistory.map((p: { amount: number }) => p.amount)).toEqual([1800, 1500]);
    const now = await hr.post(`/employees/${ali}/pay`, { fromDate: today, amount: '1,650.50', reason: 'Promoted' });
    expect(now.body.data.pay).toEqual({ amount: 1650.5, fromDate: today });
    expect(message(await hr.post(`/employees/${ali}/pay`, { fromDate: today, amount: 1700, reason: 'Again' }))).toMatch(/already a daily wage/);
    expect(message(await hr.post(`/employees/${ali}/pay`, { fromDate: day(-41), amount: 1700, reason: 'x' }))).toMatch(/before they joined/);
  });

  it('a wage entered by mistake is taken out, and both are in the audit log', async () => {
    const pay = (await hr.get(`/employees/${ali}`)).body.data.payHistory.find((p: { amount: number }) => p.amount === 1650.5);
    expect((await hr.del(`/employees/${ali}/pay/${pay.id}`)).body.data.pay.amount).toBe(1500);
    const log = await admin.auditLog.findMany({ where: { tenantId, entity: 'employee_pay', recordId: ali }, orderBy: { createdAt: 'asc' } });
    expect(log.map((l) => l.action)).toEqual(['create', 'create', 'delete']);
    expect(log[0]).toMatchObject({ before: { amount: 1500 }, after: { amount: 1800, reason: 'Yearly raise' } });
  });

  it('a wage before today needs the right for back-dating', async () => {
    const u = await admin.user.findUniqueOrThrow({ where: { loginId: 't_emp_hr' } });
    const where = { userId_siteId: { userId: u.id, siteId: siteA } };
    const had = (await admin.userSite.findUniqueOrThrow({ where })).permissions;
    await admin.userSite.update({ where, data: { permissions: had.filter((p) => p !== 'entry.backdate') } });
    expect(message(await hr.post(`/employees/${ali}/pay`, { fromDate: day(-1), amount: 1600, reason: 'Late' }))).toMatch(/Back-dating/);
    expect(message(await hr.post(`/employees/${ali}/leave`, { lastDay: day(-1) }))).toMatch(/Back-dating/);
    await admin.userSite.update({ where, data: { permissions: had } });
  });

  it('a corrected joining date moves the first wage and the first site with it', async () => {
    const body = worker({ name: 'Made-up Ali Raza', cnic: '3520212345671', joiningDate: day(-30), bankName: 'Demo Bank' });
    const r = await hr.put(`/employees/${ali}`, body);
    expect(r.body.data).toMatchObject({ joiningDate: day(-30), pay: { fromDate: day(-30) }, sites: [{ fromDate: day(-30) }] });
    expect(message(await hr.put(`/employees/${ali}`, { ...body, joiningDate: day(11) }))).toMatch(/changed before this joining date/);
  });
});

describe('leaving and coming back', () => {
  let person = '';
  const cnic = '3520288888881';
  it('records the last day; the person leaves the list after it', async () => {
    person = (await hr.post('/employees', worker({ name: 'Made-up Bilal', cnic, pay: 1200 }))).body.data.id;
    expect(message(await hr.post(`/employees/${person}/leave`, { lastDay: day(-41) }))).toMatch(/before they joined/);
    const r = await hr.post(`/employees/${person}/leave`, { lastDay: day(-10), reason: 'Went home' });
    expect(r.body.data).toMatchObject({ status: 'left', leavingDate: day(-10), leavingReason: 'Went home', sites: [{ toDate: day(-10) }], pay: { amount: 1200 } });
    const names = async (s: string) => (await hr.get(`/employees?q=Bilal&status=${s}`)).body.data.total;
    expect([await names('working'), await names('left'), await names('all')]).toEqual([0, 1, 1]);
    expect((await hr.post(`/employees/${person}/pay`, { fromDate: today, amount: 1300, reason: 'x' })).status).toBe(400);
  });

  it('the same person is not added twice: the old record is opened again, with the days between left empty', async () => {
    expect(message(await hr.post('/employees', worker({ name: 'Bilal again', cnic, joiningDate: day(-5) })))).toMatch(/who left. Open that record/);
    expect(message(await hr.post(`/employees/${person}/come-back`, { fromDate: day(-10), siteId: siteB }))).toMatch(/after their last day/);
    const r = await hr.post(`/employees/${person}/come-back`, { fromDate: day(-5), siteId: siteB });
    expect(r.body.data).toMatchObject({ status: 'working', leavingDate: null, site: { name: 'Site B' }, sites: [{ site: 'Site B', fromDate: day(-5), toDate: null }, { site: 'Site A', toDate: day(-10) }] });
    expect((await hr.del(`/employees/${person}`)).status).toBe(409);
  });

  it('a last day taken back the day after, at the same site, leaves no gap', async () => {
    await hr.post(`/employees/${person}/leave`, { lastDay: today });
    const r = await hr.post(`/employees/${person}/come-back`, { fromDate: day(1), siteId: siteB });
    expect(r.body.data.sites).toHaveLength(2);
    expect(r.body.data.sites[0]).toMatchObject({ fromDate: day(-5), toDate: null });
  });

  it('from labor to staff: the old record ends, then a second one may start', async () => {
    const staff = worker({ category: 'staff', name: 'Made-up Bilal', designationId: lists.SUPERVISOR, cnic, siteId: siteB, joiningDate: today });
    expect((await hr.post('/employees', staff)).status).toBe(409);
    await hr.post(`/employees/${person}/leave`, { lastDay: day(-1) });
    expect((await hr.post('/employees', staff)).status).toBe(201);
    expect(message(await hr.post(`/employees/${person}/come-back`, { fromDate: day(1), siteId: siteB }))).toMatch(/another record/);
  });
});

describe('deleting and records in use', () => {
  it('a record made by mistake can be deleted; only with the right', async () => {
    const id = (await hr.post('/employees', worker({ name: 'Mistake', cnic: '3520277777771', pay: 900 }))).body.data.id;
    expect((await officer.del(`/employees/${id}`)).status).toBe(403);
    expect((await hr.del(`/employees/${id}`)).status).toBe(200);
    expect((await hr.get(`/employees/${id}`)).status).toBe(404);
  });

  it('a list entry or a site in use is kept', async () => {
    const r = await boss.del(`/lists/designation/${lists.MASON}`);
    expect(r.status).toBe(409);
    expect(message(await boss.put(`/sites/${siteB}`, { code: 'B', name: 'Site B', projectId: (await admin.site.findUniqueOrThrow({ where: { id: siteB } })).projectId, isActive: false }))).toMatch(/people still work at this site/);
    expect(message(await boss.del(`/sites/${siteB}`))).toMatch(/people work or worked there/);
  });

  it('a company backup brings employees, wages and sites back', async () => {
    const count = async () => [await admin.employee.count({ where: { tenantId } }), await admin.employeePay.count({ where: { tenantId } }), await admin.assignment.count({ where: { tenantId } })];
    const before = await count();
    const b = (await boss.post('/backups')).body.data;
    await admin.employee.deleteMany({ where: { tenantId } });
    expect((await boss.post(`/backups/${b.name}/restore?wait=true`, { code: 'T_EMP', confirm: 'T_EMP' })).status).toBe(200);
    expect(await count()).toEqual(before);
    expect((await boss.get(`/employees/${ali}`)).body.data).toMatchObject({ pay: { amount: 1500 } });
  });
});
