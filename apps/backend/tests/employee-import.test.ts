import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, excelDay, MODULE_KEYS, readDate, readPeopleSheet, rolePermissions, todayIn } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

const app = createApp();
const PW = 'Im#12345';
const call = (auth: string) => (body: object) => request(app).post('/api/v1/employees/import').set('Authorization', auth).send(body);
type Client = ReturnType<typeof call>;
let tenantId = '', siteA = '', siteB = '';
let hr: Client, officer: Client, clerk: Client, keeper: Client, stranger: Client;
let serial = 0;
const cnic = () => `35202${String(++serial).padStart(7, '0')}1`;
const row = (n: number, more: object = {}) => ({ row: n, name: `Sheet ${n}`, cnic: cnic(), designation: 'Mason', site: 'Site A', joiningDate: '01/07/2026', pay: '1,500', ...more });
const ask = async (u: Client, rows: object[], more: object = {}) => (await u({ category: 'labor', rows, ...more })).body.data as { saved: number; rows: { row: number; problems: string[]; warnings: string[]; number: string | null }[] };
const people = () => admin.employee.count({ where: { tenantId } });

beforeAll(async () => {
  const co = await makeCompany('T_IMP', MODULE_KEYS), other = await makeCompany('T_IMP2', MODULE_KEYS);
  tenantId = co.company.id;
  for (const c of [co, other]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  const statusId = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const p = await admin.project.create({ data: { tenantId, code: 'P1', name: 'P1', statusId } });
  [siteA, siteB] = await Promise.all(['A', 'B'].map(async (code) => (await admin.site.create({ data: { tenantId, code, name: `Site ${code}`, projectId: p.id } })).id)) as [string, string];
  const make = async (id: string, permissions: string[], sites: string[]) => {
    const u = await makeUser(`t_imp_${id}`, PW, 'user', tenantId);
    for (const siteId of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions } });
  };
  await make('hr', rolePermissions('hr-manager', MODULE_KEYS), [siteA, siteB]);
  await make('officer', rolePermissions('hr-officer', MODULE_KEYS), [siteA]);
  await make('clerk', rolePermissions('hr-officer', MODULE_KEYS).filter((k) => !k.startsWith('wages.')), [siteA]);
  await make('keeper', rolePermissions('timekeeper', MODULE_KEYS), [siteA]);
  await makeUser('t_imp_other', PW, 'company_owner', other.company.id);
  [hr, officer, clerk, keeper, stranger] = (await Promise.all(['hr', 'officer', 'clerk', 'keeper', 'other'].map((u) => signIn(app, `t_imp_${u}`, PW)))).map(call) as [Client, Client, Client, Client, Client];
});
afterAll(async () => { await dropCompany('T_IMP'); await dropCompany('T_IMP2'); await admin.$disconnect(); });

describe('reading a sheet', () => {
  it('reads a date however it is typed, day first unless the company says otherwise', () => {
    for (const s of ['1/7/2026', '01-07-26', '1.7.2026', '1 Jul 2026', '01-July-2026', '2026-07-01', '2026-07-01 00:00:00']) expect(readDate(s), s).toBe('2026-07-01');
    expect(readDate('7/1/2026', 'MM/DD/YYYY')).toBe('2026-07-01');
    expect(readDate('1/7/98')).toBe('1998-07-01');
    for (const s of ['31/02/2026', '13/13/2026', 'July', '', '46204', '1 Xyz 2026']) expect(readDate(s), s).toBeNull();
    expect([excelDay(46204), excelDay(44742, true)]).toEqual(['2026-07-01', '2026-07-01']);
  });

  it('finds the headings, whatever stands above them and in any order', () => {
    const s = readPeopleSheet([['Tameer workers'], [], ['Joined', 'CNIC No.', 'Name', 'Blood group', 'Daily wage (Rs)'], [46204, 3520212345671, ' Aslam ', 'B+', 1500], [], [null, null, 'Bashir']], 'labor');
    expect(s).toEqual({ rows: [{ row: 4, joiningDate: '2026-07-01', cnic: '3520212345671', name: 'Aslam', pay: '1500' }, { row: 6, name: 'Bashir' }], unused: ['Blood group'], headingRow: 3 });
  });

  it('says what is wrong with a sheet that cannot be used', () => {
    expect(() => readPeopleSheet([['a', 'b'], [1, 2]], 'labor')).toThrow('No headings found');
    expect(() => readPeopleSheet([['Name', 'Monthly salary'], ['A', 1]], 'labor')).toThrow('it is for staff');
    expect(() => readPeopleSheet([['Name', 'Full name', 'CNIC'], ['A', 'B']], 'labor')).toThrow('Two columns mean "Full name"');
    expect(() => readPeopleSheet([['Name', 'CNIC']], 'labor')).toThrow('nobody under the headings');
    expect(() => readPeopleSheet([['Name', 'CNIC'], ...Array.from({ length: 1001 }, () => ['x'])], 'labor')).toThrow('Split it');
  });
});

describe('checking and adding', () => {
  it('checking saves nothing, not even a number; saving adds everybody with the first wage and the log', async () => {
    const before = await people();
    const rows = [row(2), row(3, { designation: 'mason', site: 'b', fatherName: 'Rafiq', phone: '3001112223', paymentMethod: 'Cash' }), row(4, { number: 'L-0002' })];
    const checked = await ask(hr, rows);
    expect(checked).toEqual({ saved: 0, rows: [2, 3, 4].map((n) => ({ row: n, problems: [], warnings: [], number: null })) });
    expect([await people(), await admin.numberSequence.count({ where: { tenantId } }), await admin.auditLog.count({ where: { tenantId, entity: 'employee' } })]).toEqual([before, 0, 0]);

    const done = await ask(hr, rows, { save: true });
    expect(done.saved).toBe(3);
    expect(done.rows.map((r) => r.number)).toEqual(['L-0001', 'L-0003', 'L-0002']); // the automatic number steps over the typed one
    const e = await admin.employee.findFirstOrThrow({ where: { tenantId, number: 'L-0003' }, include: { pay: true, assignments: true } });
    expect(e).toMatchObject({ name: 'Sheet 3', fatherName: 'Rafiq', phone: '03001112223', joiningDate: new Date('2026-07-01'), assignments: [{ siteId: siteB, toDate: null }], pay: [{ reason: 'Joining' }] });
    expect(Number(e.pay[0]!.amount)).toBe(1500);
    expect(await admin.auditLog.count({ where: { tenantId, entity: 'employee', recordId: e.id } })).toBe(1);
    expect(await admin.auditLog.findFirst({ where: { tenantId, entity: 'employee_import' } })).toMatchObject({ after: { category: 'labor', people: 3 } });

    // The same file again: everybody is here already.
    const again = await ask(hr, rows, { save: true });
    expect(again.saved).toBe(0);
    expect(again.rows[0]!.problems[0]).toContain('still works here');
  });

  it('tells every problem of a row at once', async () => {
    const [bad] = (await ask(hr, [{ row: 9, cnic: '123', designation: 'Astronaut', site: 'Nowhere', joiningDate: '31/02/2026', pay: 'lots', phone: 'abc' }])).rows;
    const text = bad!.problems.join(' ');
    for (const part of ['Full name: missing', 'Designation: not in the list', 'Site: not in your list of sites', 'Joining date: not a date', 'Daily wage: ', 'Mobile: ']) expect(text).toContain(part);
    const [cnicOnly] = (await ask(hr, [row(2, { cnic: '123' })])).rows;
    expect(cnicOnly!.problems).toEqual(['A CNIC number has 13 digits, like 35202-1234567-1.']);
    expect((await ask(hr, [row(2, { cnic: undefined })])).rows[0]!.problems).toEqual(['Enter the CNIC number.']); // the company's rule
    expect((await ask(hr, [row(2, { designation: 'Accountant' })])).rows[0]!.problems).toEqual(['Designation: this one is not for labor.']);
    expect((await ask(hr, [row(2, { accountNumber: '1.23456789012346e+23' })])).rows[0]!.problems[0]).toContain('Excel shortened this number');
    expect((await ask(hr, [row(2, { name: '#REF!' })])).rows[0]!.problems[0]).toContain('Excel shows an error');
    expect((await ask(hr, [row(2, { pay: '-5' })])).rows[0]!.problems[0]).toContain('above 0');
  });

  it('one bad row stops the saving of all; the others are still checked', async () => {
    const before = await people();
    const r = await ask(hr, [row(2), row(3, { designation: 'x' }), row(4)], { save: true });
    expect([r.saved, r.rows.map((x) => x.problems.length)]).toEqual([0, [0, 1, 0]]);
    expect(await people()).toBe(before);
  });

  it('finds the same person twice in the sheet, and warns of a name that is here without a CNIC', async () => {
    const same = cnic();
    const r = await ask(hr, [row(2, { cnic: same }), row(3, { cnic: same }), row(4, { number: 'X-1' }), row(5, { number: 'x-1' })]);
    expect(r.rows[1]!.problems).toEqual(['CNIC: the same as in row 2.']);
    expect(r.rows[3]!.problems).toEqual(['Employee number: the same as in row 4.']);
    await admin.companySetting.create({ data: { tenantId, key: 'cnicRequired', value: 'nobody' } });
    const w = await ask(hr, [row(2, { name: 'sheet  3', fatherName: 'RAFIQ', cnic: undefined }), row(3, { name: 'New One', cnic: undefined }), row(4, { name: 'New One', cnic: undefined, pay: undefined })]);
    expect(w.rows.map((x) => [x.problems.length, x.warnings])).toEqual([[0, ['Someone with this name is already here: L-0003.']], [0, []], [0, ['No daily wage yet.', "Same name and father's name as row 3."]]]);
    await admin.companySetting.deleteMany({ where: { tenantId, key: 'cnicRequired' } });
  });

  it('rows without a site take the one picked on the screen', async () => {
    expect((await ask(hr, [row(2, { site: undefined })])).rows[0]!.problems).toEqual(['Site: missing.']);
    const r = await ask(hr, [row(2, { site: undefined })], { siteId: siteB, save: true });
    expect(await admin.assignment.count({ where: { siteId: siteB, employee: { number: r.rows[0]!.number! } } })).toBe(1);
  });

  it('keeps to the rights: own sites, own wage rights, and who may add at all', async () => {
    expect((await ask(officer, [row(2, { site: 'Site B' })])).rows[0]!.problems).toEqual(['Site: not in your list of sites.']);
    expect((await ask(officer, [row(2, { site: undefined })], { siteId: siteB })).rows[0]!.problems).toEqual(['Site: missing.']);
    expect((await ask(officer, [row(2)])).rows[0]!.problems[0]).toContain('cannot set wages'); // sees wages, may not set them
    expect((await ask(clerk, [row(2)])).rows[0]!.problems[0]).toContain('cannot see wages');
    expect((await ask(clerk, [row(2, { pay: undefined, bankName: 'Demo Bank' })])).rows[0]!.problems[0]).toContain('cannot see wages');
    expect((await ask(clerk, [row(2, { pay: undefined })], { save: true })).saved).toBe(1);
    expect((await keeper({ category: 'labor', rows: [row(2)] })).status).toBe(403);
    expect((await ask(stranger, [row(2)])).rows[0]!.problems).toContain('Site: not in your list of sites.');
    expect((await hr({ category: 'labor', rows: [] })).status).toBe(400);
    expect((await hr({ category: 'labor', rows: Array.from({ length: 1001 }, (_, n) => ({ row: n + 2 })) })).status).toBe(400);
  });

  it('a full sheet of 1,000 people goes in', async () => {
    const rows = Array.from({ length: 1000 }, (_, n) => row(n + 2, { address: 'A street with a longer name, Lahore', notes: 'From the old list' }));
    const before = await people(), check = Date.now();
    expect((await ask(hr, rows)).rows.filter((r) => r.problems.length)).toEqual([]);
    console.log(`checked in ${((Date.now() - check) / 1000).toFixed(1)} s`);
    const start = Date.now();
    expect((await ask(hr, rows, { save: true })).saved).toBe(1000);
    console.log(`1,000 people in ${((Date.now() - start) / 1000).toFixed(1)} s`);
    expect(await people()).toBe(before + 1000);
    expect(new Set((await admin.employee.findMany({ where: { tenantId }, select: { number: true } })).map((e) => e.number)).size).toBe(before + 1000);
    expect((await admin.employee.findFirstOrThrow({ where: { tenantId }, orderBy: { createdAt: 'desc' } })).joiningDate <= new Date(addDays(todayIn('Asia/Karachi'), 0))).toBe(true);
  }, 180_000);
});
