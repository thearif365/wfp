/**
 * Starting data. Safe to re-run: it adds what is missing and never overwrites what users changed.
 *   - colour themes, platform default settings, the default logo
 *   - the first platform owner (SEED_PLATFORM_LOGIN / SEED_PLATFORM_PASSWORD)
 *   - starting lists and number series for every company that misses some
 *   - with SEED_DEMO=true: "Demo Construction", with made-up people only. Never on the live server.
 * Runs as the table owner (DATABASE_URL_ADMIN), which bypasses row-level security.
 */
import '../config/env'; // loads the settings file first (a server install names it in WFP_ENV_FILE)
import argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';
import { DEFAULT_THEMES, MODULE_KEYS, PLATFORM_ASSIGNED_SETTINGS, normalizeLoginId, passwordProblem, rolePermissions } from '@wfp/shared';
import { LOGO_KEY, defaultLogo } from '../services/brand';
import { provisionCompany } from '../services/company-setup';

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
  // The default logo (apps/backend/assets/brand-logo.*), only where no logo was ever set or removed.
  const logo = defaultLogo();
  if (logo && !(await db.platformSetting.findUnique({ where: { key: LOGO_KEY } }))) {
    await db.platformSetting.create({ data: { key: LOGO_KEY, value: logo } });
    console.log('brand logo: default');
  }

  // 3. Platform owner
  await ensureUser({ loginId: process.env.SEED_PLATFORM_LOGIN || 'admin', name: 'Platform Owner', password: needPassword('SEED_PLATFORM_PASSWORD'), role: 'platform_owner' });

  // 4. Every company gets the lists and number series that later phases added
  for (const c of await db.company.findMany()) await db.$transaction((tx) => provisionCompany(tx, c.id));

  // 5. Demo company: only when asked for
  if (process.env.SEED_DEMO === 'true') await demo();
}

async function demo() {
  const password = needPassword('SEED_DEMO_PASSWORD');
  const company = await db.company.upsert({
    where: { code: 'DEMO' },
    create: { code: 'DEMO', name: 'Demo Construction', enabledModules: MODULE_KEYS, address: 'Demo Plaza, Lahore', phone: '0300-0000000' },
    update: {},
  });
  const tenantId = company.id;
  await db.$transaction((tx) => provisionCompany(tx, tenantId));

  const sites: Record<string, string> = {};
  sites.HO = (await db.site.upsert({ where: { tenantId_code: { tenantId, code: 'HO' } }, create: { tenantId, code: 'HO', name: 'Head Office', kind: 'head_office' }, update: {} })).id;
  const status = await db.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status' }, orderBy: { code: 'asc' } }); // "Active"
  // Demo data from before projects existed sits in a project called "General": move it to the demo projects once.
  const general = await db.project.findUnique({ where: { tenantId_code: { tenantId, code: 'GENERAL' } } });
  for (const [project, projectName, code, name, address] of [
    ['CANAL', 'Canal Road Housing', 'S01', 'Canal Road Site', 'Canal Road, Lahore'],
    ['RING', 'Ring Road Flyover', 'S02', 'Ring Road Site', 'Ring Road, Lahore'],
  ] as const) {
    const p = await db.project.upsert({
      where: { tenantId_code: { tenantId, code: project } },
      create: { tenantId, code: project, name: projectName, statusId: status.id, startDate: new Date('2026-07-01') }, update: {},
    });
    const s = await db.site.upsert({ where: { tenantId_code: { tenantId, code } }, create: { tenantId, code, name, address, projectId: p.id }, update: {} });
    if (general && s.projectId === general.id) await db.site.update({ where: { id: s.id }, data: { projectId: p.id, address: s.address ?? address } });
    sites[code] = s.id;
  }
  if (general && !(await db.site.count({ where: { projectId: general.id } }))) await db.project.delete({ where: { id: general.id } });

  await ensureUser({ loginId: 'demo.admin', name: 'Demo Administrator', password, role: 'company_owner', tenantId });
  const all = Object.keys(sites);
  for (const [loginId, name, role, codes] of [
    ['demo.hr', 'Demo HR Manager', 'hr-manager', all],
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
  if (!(await db.sitePerson.count({ where: { tenantId } }))) {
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
    await db.user.updateMany({ where: { tenantId, loginId: { in: ['demo.hr', 'demo.manager'] } }, data: { newSites: true } });
  }
  console.log('demo company ready: Demo Construction (2 projects, 3 sites, 5 users)');
}

main()
  .then(() => console.log('Seed complete.'))
  .catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => db.$disconnect());
