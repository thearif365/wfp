/**
 * Starting data. Safe to re-run: it adds what is missing and never overwrites what users changed.
 *   - colour themes, platform default settings, the default logo
 *   - the first platform owner (SEED_PLATFORM_LOGIN / SEED_PLATFORM_PASSWORD; skipped with SEED_PLATFORM_OWNER=false)
 *   - starting lists and number series for every company that misses some
 *   - with SEED_DEMO=true: "Demo Construction", with made-up people only. Never on the live server.
 * Runs as the table owner (DATABASE_URL_ADMIN), which bypasses row-level security.
 */
import '../config/env'; // loads the settings file first (a server install names it in WFP_ENV_FILE)
import argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';
import { addDays, DEFAULT_THEMES, holidaySuggestions, MODULE_KEYS, PLATFORM_ASSIGNED_SETTINGS, normalizeLoginId, passwordProblem, rolePermissions, ruleDef, todayIn, type RuleValue } from '@wfp/shared';
import { GROUP_LOGO_KEY, LOGO_KEY, defaultLogo } from '../services/brand';
import { withContext } from './prisma';
import { correctionsLink } from '../modules/attendance/notices';
import { addAdjustment, askLeave, previewLeave } from '../modules/leave/leave.service';
import { attachCertificate, reportMedical } from '../modules/medical/medical.service';
import { sweepCompany } from '../modules/notifications/notifications.service';
import { approversAt, members, notify } from '../services/notify';
import { provisionCompany } from '../services/company-setup';
import { saveFile } from '../services/files';
import { addPayAdjustment, giveAdvance } from '../modules/payroll/advances.service';
import { addPayItem } from '../modules/payroll/pay-items.service';
import { createRun, periodOf } from '../modules/payroll/runs.service';
import { approveRun, finalizeRun, markPaid, submitRun } from '../modules/payroll/steps.service';
import { nextDocNumber } from '../services/sequence';

const db = new PrismaClient(); // uses DATABASE_URL_ADMIN from schema.prisma

function needPassword(name: string): string {
  const pw = process.env[name];
  if (!pw) throw new Error(`Set ${name} in your .env file.`);
  const problem = passwordProblem(pw);
  if (problem) throw new Error(`${name}: ${problem}`);
  return pw;
}

async function ensureUser(data: { loginId: string; name: string; password: string; role: string; tenantId?: string }) {
  const loginId = normalizeLoginId(data.loginId);
  const found = await db.user.findUnique({ where: { loginId } });
  if (found) { console.log(`user "${loginId}" already exists`); return found; }
  const user = await db.user.create({
    data: { loginId, name: data.name, role: data.role, tenantId: data.tenantId, passwordHash: await argon2.hash(data.password) },
  });
  console.log(`created ${data.role} "${loginId}"`);
  return user;
}

async function main() {
  // 1. Themes
  for (const [i, t] of DEFAULT_THEMES.entries()) {
    await db.theme.upsert({ where: { key: t.key }, create: { key: t.key, name: t.name, tokens: { ...t.tokens }, sort: i }, update: {} });
  }
  console.log(`themes: ${DEFAULT_THEMES.length}`);

  // 2. Platform default settings (the platform owner changes them later in the app)
  for (const s of PLATFORM_ASSIGNED_SETTINGS) {
    await db.platformSetting.upsert({ where: { key: s.key }, create: { key: s.key, value: s.default }, update: {} });
  }
  await db.platformSetting.upsert({ where: { key: 'enabledModules' }, create: { key: 'enabledModules', value: MODULE_KEYS }, update: {} });
  // The default logos (apps/backend/assets/brand-logo.* and group-logo.*), only where none was ever set or removed.
  for (const [key, name] of [[LOGO_KEY, 'brand-logo'], [GROUP_LOGO_KEY, 'group-logo']] as const) {
    const logo = defaultLogo(name);
    if (!logo || (await db.platformSetting.findUnique({ where: { key } }))) continue;
    await db.platformSetting.create({ data: { key, value: logo } });
    console.log(`${name}: default`);
  }

  // 3. Platform owner
  // (SEED_PLATFORM_OWNER=false: a server update, which has no password to give and keeps the owner as it is)
  if (process.env.SEED_PLATFORM_OWNER !== 'false') {
    await ensureUser({ loginId: process.env.SEED_PLATFORM_LOGIN || 'admin', name: 'Platform Owner', password: needPassword('SEED_PLATFORM_PASSWORD'), role: 'platform_owner' });
  }

  // 4. Every company gets the lists and number series that later phases added
  for (const c of await db.company.findMany()) await db.$transaction((tx) => provisionCompany(tx, c.id));

  // 5. Demo company: only when asked for
  if (process.env.SEED_DEMO === 'true') await demo();
}

async function demo() {
  const password = needPassword('SEED_DEMO_PASSWORD');
  const company = await db.company.upsert({
    where: { code: 'DEMO' },
    create: { code: 'DEMO', name: 'Demo Construction', enabledModules: MODULE_KEYS, isDemo: true, address: 'Demo Plaza, Lahore', phone: '0300-0000000' },
    update: { isDemo: true },
  });
  const tenantId = company.id;
  await db.$transaction((tx) => provisionCompany(tx, tenantId));

  const sites: Record<string, string> = {};
  sites.HO = (await db.site.upsert({ where: { tenantId_code: { tenantId, code: 'HO' } }, create: { tenantId, code: 'HO', name: 'Head Office', kind: 'head_office' }, update: {} })).id;
  /** A project status by code; the first one when the owner removed it from the list. */
  const statusId = async (code: string) => (await db.listItem.findFirst({ where: { tenantId, kind: 'project_status', code } })
    ?? await db.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status' }, orderBy: { code: 'asc' } })).id;
  const active = await statusId('ACTIVE');
  // Demo data from before projects existed sits in a project called "General": move it to the demo projects once.
  const general = await db.project.findUnique({ where: { tenantId_code: { tenantId, code: 'GENERAL' } } });
  for (const [project, projectName, code, name, address] of [
    ['CANAL', 'Canal Road Housing', 'S01', 'Canal Road Site', 'Canal Road, Lahore'],
    ['RING', 'Ring Road Flyover', 'S02', 'Ring Road Site', 'Ring Road, Lahore'],
  ] as const) {
    const p = await db.project.upsert({
      where: { tenantId_code: { tenantId, code: project } },
      create: { tenantId, code: project, name: projectName, statusId: active, startDate: new Date('2026-07-01') }, update: {},
    });
    const s = await db.site.upsert({ where: { tenantId_code: { tenantId, code } }, create: { tenantId, code, name, address, projectId: p.id }, update: {} });
    if (general && s.projectId === general.id) await db.site.update({ where: { id: s.id }, data: { projectId: p.id, address: s.address ?? address } });
    sites[code] = s.id;
  }
  if (general && !(await db.site.count({ where: { projectId: general.id } }))) await db.project.delete({ where: { id: general.id } });

  // A planned project with no site yet, and a finished one whose site is switched off, with an earlier supervisor in its history.
  await db.project.upsert({
    where: { tenantId_code: { tenantId, code: 'MALL' } },
    create: { tenantId, code: 'MALL', name: 'Shopping Centre', statusId: await statusId('PLANNED'), startDate: new Date('2027-02-01') }, update: {},
  });
  const school = await db.project.upsert({
    where: { tenantId_code: { tenantId, code: 'SCHOOL' } },
    create: { tenantId, code: 'SCHOOL', name: 'School Building', statusId: await statusId('COMPLETED'), startDate: new Date('2026-01-10'), endDate: new Date('2026-06-30') }, update: {},
  });
  const finished = await db.site.findUnique({ where: { tenantId_code: { tenantId, code: 'S03' } } });
  sites.S03 = (finished ?? await db.site.create({ data: {
    tenantId, code: 'S03', name: 'School Site', address: 'Model Town, Lahore', projectId: school.id, isActive: false, startDate: new Date('2026-01-10'), endDate: new Date('2026-06-30'),
  } })).id;
  if (!finished) {
    await db.sitePerson.createMany({ data: [
      { tenantId, siteId: sites.S03, role: 'manager', name: 'Demo Manager Three', fromDate: new Date('2026-01-10') },
      { tenantId, siteId: sites.S03, role: 'supervisor', name: 'Demo Supervisor Three', fromDate: new Date('2026-01-10'), toDate: new Date('2026-03-31') },
      { tenantId, siteId: sites.S03, role: 'supervisor', name: 'Demo Supervisor Four', fromDate: new Date('2026-04-01') },
    ] });
  }

  await ensureUser({ loginId: 'demo.admin', name: 'Demo Administrator', password, role: 'company_owner', tenantId });
  const all = Object.keys(sites);
  for (const [loginId, name, role, codes] of [
    ['demo.hr', 'Demo HR Manager', 'hr-manager', all],
    ['demo.officer', 'Demo HR Officer', 'hr-officer', all],
    ['demo.manager', 'Demo Management', 'management', all],
    ['demo.keeper1', 'Demo Timekeeper 1', 'timekeeper', ['S01']],
    ['demo.keeper2', 'Demo Timekeeper 2', 'timekeeper', ['S02']],
  ] as const) {
    const u = await ensureUser({ loginId, name, password, role: 'user', tenantId });
    for (const code of codes) {
      await db.userSite.upsert({
        where: { userId_siteId: { userId: u.id, siteId: sites[code] } },
        create: { tenantId, userId: u.id, siteId: sites[code], permissions: rolePermissions(role, MODULE_KEYS) }, update: {},
      });
    }
  }
  // Who runs the demo sites, and who also works in sites added later. Only while nobody was named yet.
  if (!(await db.sitePerson.count({ where: { tenantId, siteId: { in: [sites.S01, sites.S02] } } }))) {
    const from = new Date('2026-07-01');
    for (const [code, keeper, manager, supervisor] of [['S01', 'demo.keeper1', 'Demo Manager One', 'Demo Supervisor One'], ['S02', 'demo.keeper2', 'Demo Manager Two', 'Demo Supervisor Two']] as const) {
      const u = await db.user.findUniqueOrThrow({ where: { loginId: keeper } });
      const siteId = sites[code];
      await db.sitePerson.createMany({ data: [
        { tenantId, siteId, role: 'manager', name: manager, fromDate: from },
        { tenantId, siteId, role: 'supervisor', name: supervisor, fromDate: from },
        { tenantId, siteId, role: 'timekeeper', userId: u.id, name: u.name, fromDate: from },
      ] });
    }
    await db.user.updateMany({ where: { tenantId, loginId: { in: ['demo.hr', 'demo.officer', 'demo.manager'] } }, data: { newSites: true } });
  }
  await demoEmployees(tenantId, sites);
  await demoDocuments(tenantId);
  await demoTransfers(tenantId, sites);
  await demoHistory(tenantId);
  await demoRules(tenantId, sites);
  await demoRuleRequest(tenantId, sites);
  await demoNoSheets(tenantId, sites);
  await demoHolidays(tenantId, sites);
  await demoAttendance(tenantId, sites);
  await demoCorrections(tenantId, sites);
  await demoPhoneCorrection(tenantId, sites);
  await demoLeave(tenantId, sites);
  await demoUnpaidLeave(tenantId, sites);
  await demoNotifications(tenantId);
  await demoMedical(tenantId, sites);
  await demoPayroll(tenantId, sites);
  await demoStaffPayroll(tenantId, sites);
  console.log(`demo company ready: Demo Construction (4 projects, 4 sites, 6 users, ${await db.employee.count({ where: { tenantId } })} employees)`);
}

/** Made-up workers and staff: raises, someone who left, someone who came back, and one whose wage is still missing. Only while there are none. */
async function demoEmployees(tenantId: string, sites: Record<string, string>) {
  if (await db.employee.count({ where: { tenantId } })) return;
  const list = new Map((await db.listItem.findMany({ where: { tenantId } })).map((l) => [`${l.kind} ${l.code}`, l.id]));
  const anyDesignation = (await db.listItem.findFirst({ where: { tenantId, kind: 'designation' } }))?.id;
  if (!anyDesignation) return; // the owner emptied the list
  const day = (s: string) => new Date(s);
  // name, father, designation, site, joined, wage, more
  type Extra = { raise?: [string, number]; left?: string; back?: [string, string]; department?: string; bank?: boolean };
  const labor: [string, string, string, string, string, number, Extra?][] = [
    ['Aslam Demo', 'Rafiq Demo', 'MASON', 'S01', '2026-07-01', 1800, { raise: ['2026-10-01', 2000] }],
    ['Bashir Demo', 'Karim Demo', 'MASON', 'S01', '2026-07-01', 1800],
    ['Danish Demo', 'Nazir Demo', 'STEEL_FIXER', 'S01', '2026-07-15', 1900],
    ['Ejaz Demo', 'Sadiq Demo', 'CARPENTER', 'S01', '2026-08-01', 1850],
    ['Faisal Demo', 'Yousaf Demo', 'HELPER', 'S01', '2026-08-01', 1300, { raise: ['2026-11-01', 1400] }],
    ['Ghulam Demo', 'Hanif Demo', 'HELPER', 'S01', '2026-08-10', 1300, { left: '2026-11-15' }],
    ['Haider Demo', 'Iqbal Demo', 'OPERATOR', 'S02', '2026-07-01', 2200],
    ['Imran Demo', 'Latif Demo', 'MASON', 'S02', '2026-07-01', 1800],
    ['Junaid Demo', 'Majeed Demo', 'STEEL_FIXER', 'S02', '2026-09-01', 1900],
    ['Kashif Demo', 'Naeem Demo', 'HELPER', 'S02', '2026-07-20', 1300, { back: ['2026-09-30', '2026-11-01'] }],
    ['Liaqat Demo', 'Omar Demo', 'GUARD', 'S02', '2026-07-01', 1400],
    ['Munir Demo', 'Qasim Demo', 'HELPER', 'S02', '2026-12-01', 0],
  ];
  const staff: typeof labor = [
    ['Nadia Demo', 'Rashid Demo', 'ACCOUNTANT', 'HO', '2026-01-05', 85000, { department: 'ACC', bank: true }],
    ['Omer Demo', 'Saleem Demo', 'ENGINEER', 'S01', '2026-07-01', 120000, { department: 'ENG', bank: true, raise: ['2026-12-01', 130000] }],
    ['Parveen Demo', 'Tariq Demo', 'ENGINEER', 'S02', '2026-07-01', 115000, { department: 'ENG', bank: true }],
    ['Qadir Demo', 'Umar Demo', 'SUPERVISOR', 'S01', '2026-07-01', 60000, { department: 'SITE' }],
    ['Rehan Demo', 'Waqar Demo', 'DRIVER', 'HO', '2026-03-01', 42000, { department: 'ADMIN' }],
  ];
  let card = 0;
  for (const [category, letter, people] of [['labor', 'L', labor], ['staff', 'S', staff]] as const) {
    for (const [i, [name, fatherName, designation, site, joined, wage, x = {}]] of people.entries()) {
      card += 1;
      const at = { tenantId, siteId: sites[site]! };
      await db.employee.create({ data: {
        tenantId, number: `${letter}-${String(i + 1).padStart(4, '0')}`, category, name, fatherName, phone: `0300-00000${String(card).padStart(2, '0')}`, address: 'Lahore',
        cnic: `11111${String(card).padStart(7, '0')}1`, // not a number anyone has
        designationId: list.get(`designation ${designation}`) ?? anyDesignation, departmentId: x.department ? list.get(`department ${x.department}`) : undefined,
        joiningDate: day(joined), leavingDate: x.left ? day(x.left) : undefined, leavingReason: x.left ? 'Went back to his village' : undefined,
        paymentMethodId: list.get(`payment_method ${x.bank ? 'BANK' : 'CASH'}`), ...(x.bank ? { bankName: 'Demo Bank', accountTitle: name, accountNumber: `PK00DEMO${String(card).padStart(16, '0')}` } : {}),
        assignments: { create: x.back
          ? [{ ...at, fromDate: day(joined), toDate: day(x.back[0]) }, { ...at, fromDate: day(x.back[1]) }].map(({ tenantId: _t, ...a }) => a)
          : [{ siteId: at.siteId, fromDate: day(joined), toDate: x.left ? day(x.left) : undefined }] },
        pay: { create: [
          ...(wage ? [{ fromDate: day(joined), amount: wage, reason: 'Joining', setBy: 'Demo HR Manager' }] : []),
          ...(x.raise ? [{ fromDate: day(x.raise[0]), amount: x.raise[1], reason: 'Yearly raise', setBy: 'Demo HR Manager' }] : []),
        ] },
      } });
    }
  }
}

/** The history of the made-up people: joining, raises, leaving and coming back. Only for those whose record has no "made" line yet. */
async function demoHistory(tenantId: string) {
  const hr = await db.user.findFirst({ where: { tenantId, loginId: 'demo.hr' } });
  if (!hr) return;
  const people = await db.employee.findMany({
    where: { tenantId, name: { endsWith: ' Demo' } },
    include: { designation: true, pay: { orderBy: { fromDate: 'asc' } }, assignments: { orderBy: { fromDate: 'asc' }, include: { site: true } } },
  });
  const made = new Set((await db.auditLog.findMany({ where: { tenantId, entity: 'employee', action: 'create', recordId: { in: people.map((e) => e.id) } }, select: { recordId: true } })).map((l) => l.recordId));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  for (const e of people) {
    const first = e.assignments[0];
    if (made.has(e.id) || !first) continue;
    const line = (on: Date, entity: string, action: string, siteId: string, before: object | null, after: object) => ({
      tenantId, userId: hr.id, siteId, entity, action, recordId: e.id, ...(before ? { before } : {}), after, createdAt: new Date(on.getTime() + 6 * 3_600_000),
    });
    const start = e.pay[0] && iso(e.pay[0].fromDate) === iso(e.joiningDate) ? e.pay[0] : undefined;
    const lines = [line(e.joiningDate, 'employee', 'create', first.siteId, null, {
      number: e.number, name: e.name, joiningDate: iso(e.joiningDate), designation: { id: e.designation.id, name: e.designation.name }, site: { id: first.site.id, name: first.site.name },
      pay: start ? { amount: Number(start.amount), fromDate: iso(start.fromDate) } : null,
    })];
    for (const [i, p] of e.pay.entries()) {
      if (!i || p.reason !== 'Yearly raise' || p.setBy !== hr.name) continue; // changes made on the screen have their own line
      const old = e.pay[i - 1]!;
      lines.push(line(p.fromDate, 'employee_pay', 'create', first.siteId, { employee: e.number, fromDate: iso(old.fromDate), amount: Number(old.amount) }, { employee: e.number, fromDate: iso(p.fromDate), amount: Number(p.amount), reason: p.reason }));
    }
    for (const [i, a] of e.assignments.entries()) {
      const old = e.assignments[i - 1];
      if (!old?.toDate || a.fromDate.getTime() - old.toDate.getTime() <= 86_400_000) continue; // the next day: a transfer
      lines.push(line(old.toDate, 'employee', 'update', old.siteId, { number: e.number, leavingDate: null }, { number: e.number, leavingDate: iso(old.toDate), leavingReason: 'Harvest at home' }));
      lines.push(line(a.fromDate, 'employee', 'update', a.siteId, { number: e.number, leavingDate: iso(old.toDate) }, { number: e.number, leavingDate: null, cameBack: iso(a.fromDate), siteId: a.siteId }));
    }
    if (e.leavingDate && e.leavingReason) {
      const last = e.assignments.at(-1)!;
      lines.push(line(e.leavingDate, 'employee', 'update', last.siteId, { number: e.number, leavingDate: null }, { number: e.number, leavingDate: iso(e.leavingDate), leavingReason: e.leavingReason }));
    }
    await db.auditLog.createMany({ data: lines });
  }
}

/** Three changed rules: shorter days in Ramadan, an overtime rate agreed at one site, and more leave for one person. Only while there are none. */
async function demoRules(tenantId: string, sites: Record<string, string>) {
  const hr = await db.user.findFirst({ where: { tenantId, loginId: 'demo.hr' } });
  if (!hr || await db.rule.count({ where: { tenantId } })) return;
  const person = await db.employee.findFirst({ where: { tenantId, category: 'staff', name: { endsWith: ' Demo' }, leavingDate: null }, orderBy: { number: 'asc' } });
  const rules: { key: string; value: RuleValue; before: RuleValue; fromDate: string; toDate: string | null; reason: string; place: string; for: { siteId?: string; category?: string; employeeId?: string } }[] = [
    { key: 'hours.standard', value: { hours: 6 }, before: { hours: 8 }, fromDate: '2027-02-08', toDate: '2027-03-09', reason: 'Ramadan hours', place: 'Whole company', for: {} },
    { key: 'overtime.rate', value: { how: 'fixed', amount: 350 }, before: { how: 'wage' }, fromDate: '2026-12-01', toDate: null, reason: 'Rate agreed for the flyover', place: 'Ring Road Site', for: { siteId: sites.S02, category: 'labor' } },
    ...(person ? [{ key: 'leave.monthly', value: { days: 6 }, before: { days: 4 }, fromDate: '2027-01-01', toDate: null, reason: 'Agreed in the contract', place: `${person.name} (${person.number})`, for: { employeeId: person.id } }] : []),
  ];
  for (const x of rules) {
    const { place, for: who, ...rule } = x;
    const d = ruleDef(x.key)!;
    const made = await db.rule.create({ data: { tenantId, ...rule, ...who, fromDate: new Date(x.fromDate), toDate: x.toDate && new Date(x.toDate), status: 'active', createdBy: hr.name, createdById: hr.id } });
    await db.auditLog.create({ data: { tenantId, userId: hr.id, siteId: who.siteId ?? null, action: 'create', entity: 'rule', recordId: made.id, before: { value: d.say(x.before) },
      after: { rule: d.question, for: place, category: who.category ?? null, value: d.say(x.value), from: x.fromDate, to: x.toDate, reason: x.reason, status: 'active' } } });
  }
}

/** Rule changes need approval in the demo company, and one waits for it. Only while nobody has asked for a change or decided about approval. */
async function demoRuleRequest(tenantId: string, sites: Record<string, string>) {
  const hr = await db.user.findFirst({ where: { tenantId, loginId: 'demo.hr' } });
  if (!hr || await db.ruleRequest.count({ where: { tenantId } }) || await db.rule.count({ where: { tenantId, key: 'rules.approval' } })) return;
  // A demo company made before this right existed: the HR Manager gets it, as the ready-made role now has it.
  for (const x of await db.userSite.findMany({ where: { tenantId, userId: hr.id } })) {
    if (x.permissions.includes('rules.change') && !x.permissions.includes('rules.approve')) await db.userSite.update({ where: { id: x.id }, data: { permissions: [...x.permissions, 'rules.approve'] } });
  }
  const on = ruleDef('rules.approval')!, hours = ruleDef('hours.standard')!;
  const from = '2026-12-01', yes = { yes: true }, no = { yes: false };
  const made = await db.rule.create({ data: { tenantId, key: on.key, value: yes, before: no, fromDate: new Date(from), reason: 'Two people look at every change', status: 'active', createdBy: hr.name, createdById: hr.id } });
  await db.auditLog.create({ data: { tenantId, userId: hr.id, action: 'create', entity: 'rule', recordId: made.id, before: { value: on.say(no) },
    after: { rule: on.question, for: 'Whole company', category: null, value: on.say(yes), from, to: null, reason: made.reason, status: 'active' } } });
  const ask = { key: hours.key, siteId: sites.S01, value: { hours: 7 }, reason: 'Summer heat' }, first = '2027-06-01', last = '2027-08-31';
  const waits = await db.ruleRequest.create({ data: { tenantId, ...ask, action: 'set', fromDate: new Date(first), toDate: new Date(last), askedBy: hr.name, askedById: hr.id } });
  await db.auditLog.create({ data: { tenantId, userId: hr.id, siteId: sites.S01, action: 'create', entity: 'rule_request', recordId: waits.id,
    after: { rule: hours.question, request: 'New value', for: 'Canal Road Site', category: null, value: hours.say(ask.value), from: first, to: last, reason: ask.reason, askedBy: hr.name, status: 'pending' } } });
}

/** The Head Office does not use the register, so its days are not missing. Only while nobody has decided about it. */
async function demoNoSheets(tenantId: string, sites: Record<string, string>) {
  const hr = await db.user.findFirst({ where: { tenantId, loginId: 'demo.hr' } }), d = ruleDef('attendance.expected')!;
  if (!hr || !sites.HO || await db.rule.count({ where: { tenantId, key: d.key } })) return;
  const value = { how: 'none' }, before = { how: 'work' }, from = '2026-12-01', reason = 'The Head Office does not use the register yet';
  const made = await db.rule.create({ data: { tenantId, key: d.key, siteId: sites.HO, value, before, fromDate: new Date(from), reason, status: 'active', createdBy: hr.name, createdById: hr.id } });
  await db.auditLog.create({ data: { tenantId, userId: hr.id, siteId: sites.HO, action: 'create', entity: 'rule', recordId: made.id, before: { value: d.say(before) },
    after: { rule: d.question, for: 'Head Office', category: null, value: d.say(value), from, to: null, reason, status: 'active' } } });
}

/** The public holidays of 2027; one site works on Iqbal Day and has a day off of its own. Only while there are none. */
async function demoHolidays(tenantId: string, sites: Record<string, string>) {
  const hr = await db.user.findFirst({ where: { tenantId, loginId: 'demo.hr' } });
  if (!hr || await db.publicHoliday.count({ where: { tenantId } })) return;
  const all = holidaySuggestions(2027).filter((h) => !h.within).map(({ within: _w, ...h }) => h);
  const rows = [...all.map((h) => ({ ...h, place: 'Whole company' })), ...all.filter((h) => h.name === 'Iqbal Day').map((h) => ({ ...h, siteId: sites.S02, place: 'Ring Road Site', labor: 'none', staff: 'none' })),
    { name: 'Site opening', nameUr: null, from: '2027-01-15', to: '2027-01-15', expected: false, siteId: sites.S01, place: 'Canal Road Site', labor: 'paid', staff: 'paid' }];
  for (const { from, to, place, ...h } of rows) {
    const made = await db.publicHoliday.create({ data: { tenantId, ...h, fromDate: new Date(from), toDate: new Date(to) } });
    await db.auditLog.create({ data: { tenantId, userId: hr.id, siteId: made.siteId, action: 'create', entity: 'public_holiday', recordId: made.id, after: { name: h.name, nameUr: h.nameUr, for: place, from, to, labor: made.labor, staff: made.staff, expected: h.expected } } });
  }
}

/** The register of the last ten days at two sites: yesterday is a draft at the second one, and nobody has entered today yet. */
async function demoAttendance(tenantId: string, sites: Record<string, string>) {
  if (await db.attendanceDay.count({ where: { tenantId } })) return;
  const today = todayIn('Asia/Karachi');
  const status = Object.fromEntries((await db.attendanceStatus.findMany({ where: { tenantId } })).map((s) => [s.code, s.id]));
  for (const [code, login] of [['S01', 'demo.keeper1'], ['S02', 'demo.keeper2']] as const) {
    const keeper = await db.user.findFirst({ where: { tenantId, loginId: login } });
    if (!keeper || !status.P || !status.A || !status.HD || !status.H) return;
    for (let back = 10; back >= 1; back -= 1) for (const category of ['labor', 'staff'] as const) {
      const iso = addDays(today, -back), date = new Date(iso), sunday = date.getUTCDay() === 0, draft = back === 1 && code === 'S02';
      const people = await db.employee.findMany({ where: { tenantId, category, assignments: { some: { siteId: sites[code], fromDate: { lte: date }, OR: [{ toDate: null }, { toDate: { gte: date } }] } } }, orderBy: { number: 'asc' } });
      if (!people.length) continue;
      const at = new Date(`${iso}T13:30:00Z`); // half past six in the evening there
      const day = await db.attendanceDay.create({ data: { tenantId, siteId: sites[code]!, date, category, ...(draft ? {} : { status: 'submitted', submittedBy: keeper.name, submittedById: keeper.id, submittedAt: at, lockedAt: at }) } });
      for (const [i, p] of people.entries()) {
        const mark = sunday ? 'H' : (i + back) % 9 === 0 ? 'A' : (i + back) % 13 === 0 ? 'HD' : 'P', overtime = mark === 'P' && category === 'labor' && (i + back) % 4 === 0 ? 2 : 0;
        await db.attendanceEntry.create({ data: { tenantId, dayId: day.id, date, employeeId: p.id, statusId: status[mark]!, hours: mark === 'P' ? 8 : mark === 'HD' ? 4 : 0, overtime, overtimeStatus: overtime && !draft ? 'pending' : 'none', remarks: overtime ? 'Concrete pour' : null } });
      }
      if (!draft) await db.auditLog.create({ data: { tenantId, userId: keeper.id, siteId: sites[code], action: 'submit', entity: 'attendance', recordId: day.id, createdAt: at, after: { site: code, date: iso, category, late: false, people: people.length } } });
    }
  }
}

/** On the register above: the overtime of older days is decided, one correction was approved, and one waits for HR. */
async function demoCorrections(tenantId: string, sites: Record<string, string>) {
  if (await db.attendanceCorrection.count({ where: { tenantId } })) return;
  const hr = await db.user.findFirst({ where: { tenantId, loginId: 'demo.hr' } }), keeper = await db.user.findFirst({ where: { tenantId, loginId: 'demo.keeper1' } });
  const half = await db.attendanceStatus.findFirst({ where: { tenantId, code: 'HD' } });
  if (!hr || !keeper || !half) return;
  const at = new Date(), by = { overtimeBy: hr.name, overtimeAt: at };
  const older = { tenantId, overtimeStatus: 'pending', overtimeBy: null, date: { lt: new Date(addDays(todayIn('Asia/Karachi'), -4)) } };
  const no = await db.attendanceEntry.findFirst({ where: older, orderBy: { date: 'asc' } });
  if (no) await db.attendanceEntry.update({ where: { id: no.id }, data: { ...by, overtimeStatus: 'refused', overtimeNote: 'The site closed at five that day' } });
  await db.attendanceEntry.updateMany({ where: older, data: { ...by, overtimeStatus: 'approved' } });
  const marked = await db.attendanceEntry.findMany({
    where: { tenantId, overtime: 0, status: { code: 'P' }, day: { siteId: sites.S01, category: 'labor', status: 'submitted', lockedAt: { lte: at } } }, include: { status: true, employee: true }, orderBy: [{ date: 'desc' }, { employee: { number: 'asc' } }], take: 2,
  });
  for (const [i, e] of marked.entries()) {
    const done = i === 1, reason = done ? 'Went home ill at noon' : 'Came after lunch, the gate book shows it';
    const t = await db.attendanceCorrection.create({ data: {
      tenantId, siteId: sites.S01!, employeeId: e.employeeId, date: e.date, category: 'labor', oldStatusId: e.statusId, oldHours: e.hours, oldRemarks: e.remarks, newStatusId: half.id, newHours: 4, reason,
      status: done ? 'approved' : 'pending', requestedBy: keeper.name, requestedById: keeper.id, ...(done ? { decidedBy: hr.name, decidedById: hr.id, decidedAt: at } : {}),
    } });
    if (done) await db.attendanceEntry.update({ where: { id: e.id }, data: { statusId: half.id, hours: 4, remarks: null } });
    await db.auditLog.create({ data: {
      tenantId, userId: done ? hr.id : keeper.id, siteId: sites.S01, action: done ? 'approve' : 'create', entity: 'correction', recordId: t.id, before: { mark: 'P, 8 h' },
      after: { employee: e.employee.number, name: e.employee.name, date: e.date.toISOString().slice(0, 10), mark: 'HD, 4 h', reason, requestedBy: keeper.name },
    } });
  }
}

/**
 * Phase 5: marks from a phone without internet that met another change. The second site's timekeeper marked a worker absent with no signal;
 * the office had changed that line meanwhile, so it waits for HR as a correction "from a phone without internet". Only while there is none.
 */
async function demoPhoneCorrection(tenantId: string, sites: Record<string, string>) {
  if (await db.attendanceCorrection.count({ where: { tenantId, fromPhone: true } })) return;
  const keeper = await db.user.findFirst({ where: { tenantId, loginId: 'demo.keeper2' } }), hr = await db.user.findFirst({ where: { tenantId, loginId: 'demo.hr' } });
  const absent = await db.attendanceStatus.findFirst({ where: { tenantId, code: 'A' } });
  if (!keeper || !hr || !absent) return;
  const e = await db.attendanceEntry.findFirst({
    where: { tenantId, overtime: 0, status: { code: 'P' }, day: { siteId: sites.S02, category: 'labor', status: 'submitted' }, employee: { corrections: { none: {} } } },
    include: { employee: true }, orderBy: [{ date: 'desc' }, { employee: { number: 'desc' } }],
  });
  if (!e) return;
  const reason = 'Entered on a phone without internet; someone else had changed this line meanwhile.';
  const t = await db.attendanceCorrection.create({ data: {
    tenantId, siteId: sites.S02!, employeeId: e.employeeId, date: e.date, category: 'labor', oldStatusId: e.statusId, oldHours: e.hours, oldRemarks: e.remarks, newStatusId: absent.id, newHours: 0, reason,
    status: 'pending', requestedBy: keeper.name, requestedById: keeper.id, fromPhone: true,
  } });
  await db.auditLog.create({ data: {
    tenantId, userId: keeper.id, siteId: sites.S02, action: 'create', entity: 'correction', recordId: t.id, before: { mark: 'P, 8 h' },
    after: { employee: e.employee.number, name: e.employee.name, date: e.date.toISOString().slice(0, 10), mark: 'A', reason, requestedBy: keeper.name, fromPhone: true },
  } });
  // A company whose bell already rang gets this one notice too; a new company gets it with the rest.
  if (!(await db.notification.count({ where: { tenantId } }))) return;
  await withContext({ userId: '00000000-0000-0000-0000-000000000000', tenantId }, async (tx) => {
    const site = await tx.site.findUniqueOrThrow({ where: { id: t.siteId } }), date = t.date.toISOString().slice(0, 10);
    const n = { id: t.id, siteId: t.siteId, date, category: 'labor' as const, site: site.name, employee: e.employee, requestedById: keeper.id };
    await notify(tx, tenantId, approversAt(await members(tx, tenantId), t.siteId), { kind: 'correction.asked', siteId: t.siteId, link: correctionsLink(n, 'pending'), data: { site: site.name, date, category: 'labor', employee: e.employee.name, by: keeper.name } }, keeper.id);
  });
}

/**
 * Phase 6: leave. Two days of paid leave last week, approved by HR, which replaced the marks on the register; leave next week that waits
 * for approval; and an opening balance carried over from the old leave register. Through the application, as HR would do it. Only while there is none.
 */
async function demoLeave(tenantId: string, sites: Record<string, string>) {
  if (await db.leaveRequest.count({ where: { tenantId } })) return;
  const hr = await db.user.findFirst({ where: { tenantId, loginId: 'demo.hr' } }), officer = await db.user.findFirst({ where: { tenantId, loginId: 'demo.officer' } });
  const paid = await db.attendanceStatus.findFirst({ where: { tenantId, code: 'PL' } });
  const staff = async (site: string) => db.employee.findMany({ where: { tenantId, category: 'staff', leavingDate: null, assignments: { some: { siteId: sites[site], toDate: null } } }, orderBy: { number: 'asc' } });
  const [one, three] = await staff('S01'), [two] = await staff('S02');
  if (!hr || !officer || !paid || !one || !two) return;
  const ctx = (u: { id: string; name: string; loginId: string }) => ({ userId: u.id, tenantId, role: 'user' as const, loginId: u.loginId, name: u.name });
  const today = todayIn('Asia/Karachi');
  // Two working days of last week, wherever the weekly holiday falls.
  let from = addDays(today, -6);
  while (new Date(from).getUTCDay() === 0) from = addDays(from, 1);
  const to = new Date(addDays(from, 1)).getUTCDay() === 0 ? addDays(from, 2) : addDays(from, 1);
  await withContext(ctx(hr), (tx) => askLeave(tx, ctx(hr), { employeeId: one.id, statusId: paid.id, from, to, reason: 'Brother\'s wedding in Sahiwal' })).catch((e) => console.warn(`demo leave skipped: ${(e as Error).message}`));
  // Next week, waiting for approval: asked for by the HR officer.
  const later = { employeeId: two.id, statusId: paid.id, from: addDays(today, 7), to: addDays(today, 9) };
  const p = await withContext(ctx(officer), (tx) => previewLeave(tx, ctx(officer), later));
  if (!p.problem) {
    const t = await db.leaveRequest.create({ data: {
      tenantId, employeeId: two.id, siteId: sites.S02!, category: 'staff', statusId: paid.id, fromDate: new Date(later.from), toDate: new Date(later.to), days: p.counted, unpaidDays: p.unpaid,
      reason: 'Family visit to a doctor in Lahore', status: 'pending', requestedBy: officer.name, requestedById: officer.id,
    } });
    await db.auditLog.create({ data: { tenantId, userId: officer.id, siteId: sites.S02, action: 'create', entity: 'leave', recordId: t.id, after: { employee: two.number, name: two.name, leave: 'PL', from: later.from, to: later.to, days: p.counted, reason: t.reason } } });
  }
  if (three) await withContext(ctx(hr), (tx) => addAdjustment(tx, ctx(hr), { employeeId: three.id, month: today.slice(0, 7), kind: 'opening', days: 6, reason: 'Balance from the old leave register' }));
}

/** The leave register shows two kinds: a worker of the first site took a day of unpaid leave this month. Only while there is none. */
async function demoUnpaidLeave(tenantId: string, sites: Record<string, string>) {
  const unpaid = await db.attendanceStatus.findFirst({ where: { tenantId, code: 'UL' } });
  if (!unpaid || await db.leaveRequest.count({ where: { tenantId, statusId: unpaid.id } })) return;
  const hr = await db.user.findFirst({ where: { tenantId, loginId: 'demo.hr' } });
  const [, worker] = await db.employee.findMany({ where: { tenantId, category: 'labor', leavingDate: null, assignments: { some: { siteId: sites.S01, toDate: null } } }, orderBy: { number: 'asc' } });
  if (!hr || !worker) return;
  const ctx = { userId: hr.id, tenantId, role: 'user' as const, loginId: hr.loginId, name: hr.name };
  const today = todayIn('Asia/Karachi');
  // A working day earlier this month, or today on the first days of a month.
  let day = addDays(today, -3);
  while (new Date(day).getUTCDay() === 0) day = addDays(day, -1);
  if (day.slice(0, 7) !== today.slice(0, 7)) day = today;
  await withContext(ctx, (tx) => askLeave(tx, ctx, { employeeId: worker.id, statusId: unpaid.id, from: day, to: day, reason: 'Went to the village for a family matter' }))
    .catch((e) => console.warn(`demo unpaid leave skipped: ${(e as Error).message}`));
}

/**
 * Medical leave: one HR recorded last week with a certificate (approved, on the register), and one the timekeeper of the first site
 * reported from the phone today, which waits for HR (the bell says so). Only while there is none.
 */
async function demoMedical(tenantId: string, sites: Record<string, string>) {
  if (await db.medicalLeave.count({ where: { tenantId } })) return;
  const hr = await db.user.findFirst({ where: { tenantId, loginId: 'demo.hr' } }), keeper = await db.user.findFirst({ where: { tenantId, loginId: 'demo.keeper1' } });
  const at = (category: string) => db.employee.findMany({ where: { tenantId, category, leavingDate: null, assignments: { some: { siteId: sites.S01, toDate: null } } }, orderBy: { number: 'asc' } });
  const [, ill] = await at('staff'), [hurt] = await at('labor');
  if (!hr || !keeper || !ill || !hurt) return;
  const ctx = (u: { id: string; name: string; loginId: string }) => ({ userId: u.id, tenantId, role: 'user' as const, loginId: u.loginId, name: u.name });
  const today = todayIn('Asia/Karachi');
  let from = addDays(today, -11);
  while (new Date(from).getUTCDay() === 0) from = addDays(from, 1);
  const skip = (e: unknown) => console.warn(`demo medical leave skipped: ${(e as Error).message}`);
  await withContext(ctx(hr), async (tx) => {
    const r = await reportMedical(tx, ctx(hr), { employeeId: ill.id, from, to: addDays(from, 2), note: 'Typhoid fever. The doctor ordered three days of rest.' });
    await attachCertificate(tx, ctx(hr), r.id, demoPdf(['MEDICAL CERTIFICATE', `${ill.name}, ${ill.number}`, 'Rest for three days.', 'Made up. Not a real paper.']), 'medical-certificate.pdf');
  }).catch(skip);
  await withContext(ctx(keeper), (tx) => reportMedical(tx, ctx(keeper), { employeeId: hurt.id, from: today, to: today, note: 'Hurt a hand on the site; the clinic put a bandage on it.', fromPhone: true })).catch(skip);
}

/**
 * The bell: one round of the check the server makes every five minutes (overdue days), and the two demo corrections as notices.
 * Through the application's own connection, inside the company, as the server does it. Only while there are none.
 */
async function demoNotifications(tenantId: string) {
  if (await db.notification.count({ where: { tenantId } })) return;
  await withContext({ userId: '00000000-0000-0000-0000-000000000000', tenantId }, async (tx) => {
    await sweepCompany(tx, tenantId);
    const all = await members(tx, tenantId);
    for (const t of await tx.attendanceCorrection.findMany({ include: { site: true, employee: true }, orderBy: { requestedAt: 'asc' } })) {
      const about = { site: t.site.name, date: t.date.toISOString().slice(0, 10), category: t.category as 'labor' | 'staff', employee: t.employee.name };
      const n = { id: t.id, siteId: t.siteId, date: about.date, category: about.category, site: about.site, employee: t.employee, requestedById: t.requestedById };
      if (t.status === 'pending') await notify(tx, tenantId, approversAt(all, t.siteId), { kind: 'correction.asked', siteId: t.siteId, link: correctionsLink(n, 'pending'), data: { ...about, by: t.requestedBy } }, t.requestedById);
      else await notify(tx, tenantId, all.filter((m) => m.id === t.requestedById), { kind: 'correction.decided', siteId: t.siteId, link: correctionsLink(n, t.status), data: { ...about, by: t.decidedBy ?? '', approved: t.status === 'approved', note: t.note } });
    }
  });
}

type DemoTx = Parameters<Parameters<typeof withContext>[1]>[0];
/**
 * Phase 7: labor payroll. The register is filled back to the start of the period before last; a food allowance, an advance recovered
 * over two payrolls and a one-off bonus; then both sites' payroll of the period before last finalized and paid (one worker at the second
 * site not yet), the first site's last period sent for approval, and the second site's calculated, held up by the worker with no wage.
 * Through the application, as HR would do it. Only while there is none.
 */
async function demoPayroll(tenantId: string, sites: Record<string, string>) {
  if (await db.payrollRun.count({ where: { tenantId } })) return;
  const users = new Map((await db.user.findMany({ where: { tenantId } })).map((u) => [u.loginId, u]));
  const hr = users.get('demo.hr'), officer = users.get('demo.officer');
  const status = Object.fromEntries((await db.attendanceStatus.findMany({ where: { tenantId } })).map((s) => [s.code, s.id]));
  if (!hr || !officer || !status.P || !status.A || !status.H) return;
  const ctx = (u: { id: string; name: string; loginId: string }) => ({ userId: u.id, tenantId, role: 'user' as const, loginId: u.loginId, name: u.name });
  const as = <T>(u: { id: string; name: string; loginId: string }, f: (tx: DemoTx, c: ReturnType<typeof ctx>) => Promise<T>) => withContext(ctx(u), (tx) => f(tx, ctx(u)));
  const skip = (e: unknown) => { console.warn(`demo payroll skipped: ${(e as Error).message}`); return null; };
  const today = todayIn('Asia/Karachi');
  const now = await as(hr, (tx, c) => periodOf(tx, c, 'labor', today));
  const last = now.previous, before = await as(hr, (tx, c) => periodOf(tx, c, 'labor', addDays(last.from, -1)));

  // The register, submitted, from the start of the period before last up to the days already entered.
  for (const [code, login] of [['S01', 'demo.keeper1'], ['S02', 'demo.keeper2']] as const) {
    const keeper = users.get(login);
    if (!keeper) continue;
    for (let iso = before.from, k = 0; iso <= last.to && iso < today; iso = addDays(iso, 1), k += 1) for (const category of ['labor', 'staff'] as const) {
      const date = new Date(iso);
      if (await db.attendanceDay.findFirst({ where: { tenantId, siteId: sites[code], date, category } })) continue;
      const people = await db.employee.findMany({ where: { tenantId, category, assignments: { some: { siteId: sites[code], fromDate: { lte: date }, OR: [{ toDate: null }, { toDate: { gte: date } }] } } }, orderBy: { number: 'asc' } });
      if (!people.length) continue;
      const at = new Date(`${iso}T13:30:00Z`), sunday = date.getUTCDay() === 0;
      const day = await db.attendanceDay.create({ data: { tenantId, siteId: sites[code]!, date, category, status: 'submitted', submittedBy: keeper.name, submittedById: keeper.id, submittedAt: at, lockedAt: at } });
      for (const [i, p] of people.entries()) {
        const mark = sunday ? 'H' : (i + k) % 11 === 0 ? 'A' : 'P', overtime = mark === 'P' && category === 'labor' && (i + k) % 5 === 0 ? 2 : 0;
        await db.attendanceEntry.create({ data: {
          tenantId, dayId: day.id, date, employeeId: p.id, statusId: status[mark]!, hours: mark === 'P' ? 8 : 0, overtime, remarks: overtime ? 'Shuttering' : null,
          overtimeStatus: overtime ? 'approved' : 'none', ...(overtime ? { overtimeBy: hr.name, overtimeAt: new Date(at.getTime() + 3_600_000) } : {}),
        } });
      }
      await db.auditLog.create({ data: { tenantId, userId: keeper.id, siteId: sites[code], action: 'submit', entity: 'attendance', recordId: day.id, createdAt: at, after: { site: code, date: iso, category, late: false, people: people.length } } });
    }
  }

  // Allowance, advance and a one-off amount, for three workers of the first site.
  const worker = (number: string) => db.employee.findFirst({ where: { tenantId, number, name: { endsWith: ' Demo' } } });
  const [aslam, bashir, ejaz] = [await worker('L-0001'), await worker('L-0002'), await worker('L-0004')];
  const food = await db.listItem.findFirst({ where: { tenantId, kind: 'pay_item', code: 'FOOD', isActive: true } });
  if (aslam && food) await as(hr, (tx, c) => addPayItem(tx, c, aslam.id, { itemId: food.id, basis: 'day', amount: 150, from: before.from, note: 'Works away from home' })).catch(skip);
  if (bashir) await as(hr, (tx, c) => giveAdvance(tx, c, { employeeId: bashir.id, givenOn: addDays(before.from, 2), amount: 6000, how: 'parts', parts: 2, reason: 'Medicine for his mother' })).catch(skip);
  if (ejaz) await as(hr, (tx, c) => addPayAdjustment(tx, c, { employeeId: ejaz.id, kind: 'earning', amount: 2000, forDate: addDays(before.from, 5), reason: 'Bonus for the roof slab finished early' })).catch(skip);

  const make = (siteId: string, date: string) => as(officer, (tx, c) => createRun(tx, c, { category: 'labor', date, scope: 'site', siteId }));
  const paidOn = addDays(before.to, 2) < today ? addDays(before.to, 2) : today;
  for (const code of ['S01', 'S02'] as const) {
    const run = await make(sites[code]!, before.from).catch(skip);
    if (!run) continue;
    const done = await as(officer, (tx, c) => submitRun(tx, c, run.id))
      .then(() => as(hr, (tx, c) => approveRun(tx, c, run.id)))
      .then(() => as(hr, (tx, c) => finalizeRun(tx, c, run.id))).catch(skip);
    if (!done) continue;
    const unpaid = code === 'S02' ? done.items[done.items.length - 1]?.id : undefined; // away on pay day
    const itemIds = done.items.filter((i) => i.id !== unpaid).map((i) => i.id);
    await as(hr, (tx, c) => markPaid(tx, c, run.id, unpaid ? { itemIds, date: paidOn } : { all: true, date: paidOn })).catch(skip);
  }
  const first = await make(sites.S01!, last.from).catch(skip);
  if (first) await as(officer, (tx, c) => submitRun(tx, c, first.id)).catch(skip);
  await make(sites.S02!, last.from).catch(skip);
}

/**
 * Phase 8: staff payroll for last salary month. The staff register of that month is filled where it is missing (the head office by HR),
 * then the head office's payroll is finalized and paid, the first site's sent for approval, and the second site's calculated.
 * Through the application, as HR would do it. Only while there is no staff payroll.
 */
async function demoStaffPayroll(tenantId: string, sites: Record<string, string>) {
  if (await db.payrollRun.count({ where: { tenantId, category: 'staff' } })) return;
  const users = new Map((await db.user.findMany({ where: { tenantId } })).map((u) => [u.loginId, u]));
  const hr = users.get('demo.hr'), officer = users.get('demo.officer');
  const status = Object.fromEntries((await db.attendanceStatus.findMany({ where: { tenantId } })).map((s) => [s.code, s.id]));
  if (!hr || !officer || !status.P || !status.A || !status.H) return;
  const ctx = (u: { id: string; name: string; loginId: string }) => ({ userId: u.id, tenantId, role: 'user' as const, loginId: u.loginId, name: u.name });
  const as = <T>(u: { id: string; name: string; loginId: string }, f: (tx: DemoTx, c: ReturnType<typeof ctx>) => Promise<T>) => withContext(ctx(u), (tx) => f(tx, ctx(u)));
  const skip = (e: unknown) => { console.warn(`demo staff payroll skipped: ${(e as Error).message}`); return null; };
  const today = todayIn('Asia/Karachi');
  const month = (await as(hr, (tx, c) => periodOf(tx, c, 'staff', today))).previous;

  for (const [code, login] of [['HO', 'demo.hr'], ['S01', 'demo.keeper1'], ['S02', 'demo.keeper2']] as const) {
    const by = users.get(login);
    if (!by || !sites[code]) continue;
    for (let iso = month.from, k = 0; iso <= month.to; iso = addDays(iso, 1), k += 1) {
      const date = new Date(iso);
      if (await db.attendanceDay.findFirst({ where: { tenantId, siteId: sites[code], date, category: 'staff' } })) continue;
      const people = await db.employee.findMany({ where: { tenantId, category: 'staff', assignments: { some: { siteId: sites[code], fromDate: { lte: date }, OR: [{ toDate: null }, { toDate: { gte: date } }] } } }, orderBy: { number: 'asc' } });
      if (!people.length) continue;
      const at = new Date(`${iso}T12:30:00Z`), sunday = date.getUTCDay() === 0;
      const day = await db.attendanceDay.create({ data: { tenantId, siteId: sites[code]!, date, category: 'staff', status: 'submitted', submittedBy: by.name, submittedById: by.id, submittedAt: at, lockedAt: at } });
      for (const [i, p] of people.entries()) {
        const mark = sunday ? 'H' : (i + k) % 13 === 0 ? 'A' : 'P';
        await db.attendanceEntry.create({ data: { tenantId, dayId: day.id, date, employeeId: p.id, statusId: status[mark]!, hours: mark === 'P' ? 8 : 0 } });
      }
      await db.auditLog.create({ data: { tenantId, userId: by.id, siteId: sites[code], action: 'submit', entity: 'attendance', recordId: day.id, createdAt: at, after: { site: code, date: iso, category: 'staff', late: false, people: people.length } } });
    }
  }

  const make = (who: typeof hr, siteId: string) => as(who, (tx, c) => createRun(tx, c, { category: 'staff', date: month.from, scope: 'site', siteId }));
  const office = sites.HO ? await make(hr, sites.HO).catch(skip) : null;
  if (office) {
    const done = await as(hr, (tx, c) => submitRun(tx, c, office.id))
      .then(() => as(hr, (tx, c) => approveRun(tx, c, office.id)))
      .then(() => as(hr, (tx, c) => finalizeRun(tx, c, office.id))).catch(skip);
    const paidOn = addDays(month.to, 1) < today ? addDays(month.to, 1) : today;
    if (done) await as(hr, (tx, c) => markPaid(tx, c, office.id, { all: true, date: paidOn })).catch(skip);
  }
  const first = await make(officer, sites.S01!).catch(skip);
  if (first) await as(officer, (tx, c) => submitRun(tx, c, first.id)).catch(skip);
  await make(officer, sites.S02!).catch(skip);
}

/** A one-page PDF that says what it is. */
function demoPdf(lines: string[]) {
  const text = `BT /F1 20 Tf 60 760 Td 30 TL ${lines.map((l) => `(${l.replace(/[\\()]/g, '')}) Tj T*`).join(' ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const start = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return start; });
  const table = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${out}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`, 'latin1');
}

/** Made-up papers: one that has run out, one that soon will, one without a date. Only while there are none. */
async function demoDocuments(tenantId: string) {
  if (await db.employeeFile.count({ where: { tenantId } })) return;
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  for (const [number, code, validUntil, note] of [
    ['L-0001', 'CNIC', inDays(-12), null], ['L-0002', 'CNIC', inDays(20), null], ['S-0001', 'APPOINTMENT', null, 'Signed copy'],
  ] as const) {
    const e = await db.employee.findFirst({ where: { tenantId, number, name: { endsWith: ' Demo' } } });
    const type = await db.listItem.findFirst({ where: { tenantId, kind: 'document_type', code } });
    if (!e || !type) continue;
    const stored = await saveFile(tenantId, demoPdf(['DEMO DOCUMENT', type.name, `${e.name}, ${e.number}`, 'Made up. Not a real paper.']));
    await db.employeeFile.create({ data: {
      ...stored, tenantId, employeeId: e.id, kind: 'document', typeId: type.id, name: `${number} ${type.name}.pdf`, mime: 'application/pdf', validUntil: validUntil ? new Date(validUntil) : null, note, addedBy: 'Demo HR Manager',
    } });
  }
}

/** Made-up moves: one done, one approved for next week, one waiting and one refused. Only while there are none. */
async function demoTransfers(tenantId: string, sites: Record<string, string>) {
  if (await db.transfer.count({ where: { tenantId } })) return;
  const users = new Map((await db.user.findMany({ where: { tenantId } })).map((u) => [u.loginId, u]));
  const hr = users.get('demo.hr'), officer = users.get('demo.officer');
  if (!hr || !officer) return;
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  for (const [number, from, to, start, reason, status] of [
    ['L-0003', 'S01', 'S02', inDays(-10), 'Steel work begins at the flyover', 'approved'], ['L-0008', 'S02', 'S01', inDays(7), 'Brickwork at block B', 'approved'],
    ['L-0005', 'S01', 'S02', inDays(3), 'More helpers needed for the pour', 'pending'], ['L-0011', 'S02', 'HO', inDays(1), 'Guard for the office', 'refused'],
  ] as const) {
    const e = await db.employee.findFirst({ where: { tenantId, number, name: { endsWith: ' Demo' }, leavingDate: null }, include: { assignments: { where: { toDate: null } } } });
    const open = e?.assignments[0];
    if (!e || !open || open.siteId !== sites[from] || open.fromDate.toISOString().slice(0, 10) >= start) continue;
    await db.$transaction(async (tx) => {
      const decided = status !== 'pending';
      const t = await tx.transfer.create({ data: {
        tenantId, number: await nextDocNumber(tx, tenantId, 'TR', open.siteId, inDays(0)), employeeId: e.id, fromSiteId: open.siteId, toSiteId: sites[to]!, startDate: new Date(start), reason, status,
        requestedBy: officer.name, requestedById: officer.id, ...(decided ? { decidedBy: hr.name, decidedById: hr.id, decidedAt: new Date(), note: status === 'refused' ? 'The office has a guard already' : null } : {}),
      } });
      if (status === 'approved') {
        await tx.assignment.update({ where: { id: open.id }, data: { toDate: new Date(new Date(start).getTime() - 86_400_000) } });
        await tx.assignment.create({ data: { tenantId, employeeId: e.id, siteId: sites[to]!, fromDate: new Date(start) } });
      }
      const after = { transfer: t.number, employee: number, name: e.name, fromSiteId: open.siteId, toSiteId: sites[to]!, startDate: start, reason };
      for (const [by, action] of [[officer, 'create'], ...(decided ? [[hr, status === 'approved' ? 'approve' : 'refuse'] as const] : [])] as const) {
        await tx.auditLog.create({ data: { tenantId, userId: by.id, siteId: open.siteId, action, entity: 'transfer', recordId: e.id, after: { ...after, note: action === 'refuse' ? t.note : null }, createdAt: new Date(Date.now() + (action === 'create' ? 0 : 1000)) } });
      }
    });
  }
}

main()
  .then(() => console.log('Seed complete.'))
  .catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => db.$disconnect());
