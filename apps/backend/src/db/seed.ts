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
  for (const [code, name] of [['HO', 'Head Office'], ['S01', 'Canal Road Site'], ['S02', 'Ring Road Site']] as const) {
    sites[code] = (await db.site.upsert({ where: { tenantId_code: { tenantId, code } }, create: { tenantId, code, name }, update: {} })).id;
  }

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
  console.log('demo company ready: Demo Construction (3 sites, 5 users)');
}

main()
  .then(() => console.log('Seed complete.'))
  .catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => db.$disconnect());
