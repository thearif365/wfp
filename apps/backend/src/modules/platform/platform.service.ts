import argon2 from 'argon2';
import { withCoreModules, MODULE_KEYS, THEME_TOKEN_KEYS, THEME_OPTIONAL_TOKEN_KEYS, normalizeLoginId, passwordProblem, LOGIN_ID_PATTERN } from '@wfp/shared';
import { setContext, unlockPayroll, type Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { audit, OWN_ACCOUNT_ACTIONS } from '../../services/audit';
import { PHONE_CODE_OFF } from '../auth/phone-code.service';
import { provisionCompany } from '../../services/company-setup';
import { readSetup, writeSetup, type Setup } from '../../services/copy-setup';
import { cleanSettings, getPlatformSettings, getSettings, saveCompanySettings, signInRules } from '../../services/settings';
import { AppError, badRequest, inUse, notFound } from '../../utils/errors';
import { findLogin } from '../auth/auth.service';

/**
 * Platform owner work. Runs with ctx.platform = true. Company tables (sites, settings) are only
 * visible inside a company, so to read or write them we switch the context to that company first.
 */
const asCompany = (tx: Tx, ctx: AuthCtx, tenantId: string) => setContext(tx, { userId: ctx.userId, tenantId, platform: true });
const asPlatform = (tx: Tx, ctx: AuthCtx) => setContext(tx, { userId: ctx.userId, platform: true });

export interface CompanyInput {
  code: string; name: string; address?: string | null; phone?: string | null; email?: string | null;
  enabledModules: string[]; status?: 'active' | 'suspended';
  /** A company of made-up people (strip on every page, no paid marks). */
  isDemo?: boolean;
  /** Platform-assigned settings: currency, date format, time zone, default theme, limits. */
  settings?: Record<string, unknown>;
}
export interface NewCompanyInput extends CompanyInput {
  owner: { loginId: string; name: string; password: string };
  firstSite?: { code: string; name: string };
  /** checklist: empty, with "Getting ready" on Home; copy: the setup of copyFrom; empty: no "Getting ready". Left out: the setting newCompanyStart. */
  start?: 'checklist' | 'copy' | 'empty';
  copyFrom?: string;
}

const cleanModules = (mods: string[]) => {
  const bad = mods.filter((m) => !(MODULE_KEYS as string[]).includes(m));
  if (bad.length) throw badRequest(`Unknown module: ${bad.join(', ')}.`);
  return withCoreModules(mods);
};

/** Throws when a User ID is badly formed or already used anywhere on the platform. */
export async function checkNewLoginId(loginId: string) {
  const id = normalizeLoginId(loginId);
  if (!LOGIN_ID_PATTERN.test(id)) throw badRequest('User ID: 3 to 30 letters, digits, dots, dashes or underscores, no spaces.');
  if (await findLogin(id)) throw new AppError(409, 'login_taken', `The User ID "${id}" is already taken. Please pick another.`);
  return id;
}

export async function listCompanies(tx: Tx, ctx: AuthCtx, q?: string) {
  const companies = await tx.company.findMany({
    where: q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }] } : undefined,
    orderBy: { name: 'asc' },
  });
  const out = [];
  for (const c of companies) {
    await asCompany(tx, ctx, c.id);
    const [settings, siteCount, users] = await Promise.all([
      getSettings(tx, c.id),
      tx.site.count({ where: { tenantId: c.id } }),
      tx.user.findMany({ where: { tenantId: c.id }, select: { loginId: true, name: true, role: true, createdAt: true }, orderBy: { createdAt: 'asc' } }),
    ]);
    const owner = users.find((u) => u.role === 'company_owner');
    out.push({ ...c, settings, siteCount, userCount: users.length, owner: owner ? { loginId: owner.loginId, name: owner.name } : null });
  }
  await asPlatform(tx, ctx);
  return out;
}

/** Creates a company with its first site, its owner and its starting lists, all in one go. */
export async function createCompany(tx: Tx, ctx: AuthCtx, input: NewCompanyInput) {
  const settings = cleanSettings(input.settings, 'platform');
  const loginId = await checkNewLoginId(input.owner.loginId);
  const problem = passwordProblem(input.owner.password);
  if (problem) throw badRequest(problem);
  const start = input.start ?? String((await getPlatformSettings(tx)).newCompanyStart ?? 'checklist');
  let setup: Setup | null = null;
  if (start === 'copy') {
    if (!input.copyFrom) throw badRequest('Pick the company whose setup to copy.');
    if (!(await tx.company.findUnique({ where: { id: input.copyFrom }, select: { id: true } }))) throw notFound('Company to copy from');
    await asCompany(tx, ctx, input.copyFrom);
    setup = await readSetup(tx, input.copyFrom);
    await asPlatform(tx, ctx);
  }

  const company = await tx.company.create({
    data: {
      code: input.code, name: input.name, address: input.address, phone: input.phone, email: input.email,
      status: input.status ?? 'active', enabledModules: cleanModules(input.enabledModules), isDemo: input.isDemo ?? false,
    },
  });
  await asCompany(tx, ctx, company.id);
  await saveCompanySettings(tx, company.id, settings);
  const site = await tx.site.create({
    data: { tenantId: company.id, code: input.firstSite?.code ?? 'HO', name: input.firstSite?.name ?? 'Head Office', kind: 'head_office' },
  });
  const copied = setup ? await writeSetup(tx, company.id, setup, { id: ctx.userId!, name: 'Platform support' }) : null;
  await provisionCompany(tx, company.id); // after a copy it only adds what the source lacks
  if (start === 'empty') await saveCompanySettings(tx, company.id, [{ key: 'showGettingReady', value: false }]);
  const owner = await tx.user.create({
    data: { tenantId: company.id, loginId, name: input.owner.name, role: 'company_owner', passwordHash: await argon2.hash(input.owner.password) },
  });
  const cctx = { ...ctx, tenantId: company.id };
  await audit(tx, cctx, { action: 'create', entity: 'company', recordId: company.id, after: { ...company, settings } });
  await audit(tx, cctx, { action: 'create', entity: 'site', recordId: site.id, siteId: site.id, after: site });
  await audit(tx, cctx, { action: 'create', entity: 'user', recordId: owner.id, after: { loginId, name: owner.name, role: owner.role } });
  if (setup) await audit(tx, cctx, { action: 'copy_setup', entity: 'company', recordId: company.id, after: { from: input.copyFrom, fromName: setup.name, ...copied } });
  await asPlatform(tx, ctx);
  return { ...company, start, copied };
}

export async function updateCompany(tx: Tx, ctx: AuthCtx, id: string, input: CompanyInput) {
  const before = await tx.company.findUnique({ where: { id } });
  if (!before) throw notFound('Company');
  const settings = cleanSettings(input.settings, 'platform');
  const after = await tx.company.update({
    where: { id },
    data: {
      code: input.code, name: input.name, address: input.address, phone: input.phone, email: input.email,
      status: input.status ?? before.status, enabledModules: cleanModules(input.enabledModules), isDemo: input.isDemo ?? before.isDemo,
    },
  });
  await asCompany(tx, ctx, id);
  await saveCompanySettings(tx, id, settings);
  await audit(tx, { ...ctx, tenantId: id }, { action: 'update', entity: 'company', recordId: id, before, after: { ...after, settings } });
  await asPlatform(tx, ctx);
  return after;
}

/**
 * Deletes a company only if nobody has worked in it yet (only sign-ins and setup so far).
 * Otherwise it should be suspended, which keeps its records.
 */
export async function deleteCompany(tx: Tx, ctx: AuthCtx, id: string) {
  const company = await tx.company.findUnique({ where: { id } });
  if (!company) throw notFound('Company');
  await asCompany(tx, ctx, id);
  const companyUsers = (await tx.user.findMany({ where: { tenantId: id }, select: { id: true } })).map((u) => u.id);
  const work = await tx.auditLog.count({
    where: { tenantId: id, userId: { in: companyUsers }, action: { notIn: OWN_ACCOUNT_ACTIONS } },
  });
  if (work > 0) throw inUse('People have already entered data in this company, so it cannot be deleted. Suspend it instead.');
  await tx.employee.deleteMany({ where: { tenantId: id } }); // before the sites they point to
  await tx.numberSequence.deleteMany({ where: { tenantId: id } });
  await asPlatform(tx, ctx);
  await unlockPayroll(tx);
  await tx.company.delete({ where: { id } }); // sites, users, lists and settings go with it
  await audit(tx, ctx, { action: 'delete', entity: 'company', recordId: id, before: company });
}

/** Sets a new password for the company's first owner (when they forgot it). Also unlocks the account, and on request switches off the phone code (lost phone). */
export async function resetOwnerPassword(tx: Tx, ctx: AuthCtx, id: string, password: string, phoneCodeOff = false) {
  const owner = await tx.user.findFirst({ where: { tenantId: id, role: 'company_owner' }, orderBy: { createdAt: 'asc' } });
  if (!owner) throw notFound('Super Administrator');
  await asCompany(tx, ctx, id);
  const problem = passwordProblem(password, (await signInRules(tx, id)).minLength);
  if (problem) throw badRequest(problem);
  await tx.user.update({
    where: { id: owner.id },
    data: { passwordHash: await argon2.hash(password), failedLogins: 0, lockedUntil: null, isActive: true, tokenVersion: { increment: 1 }, ...(phoneCodeOff ? PHONE_CODE_OFF : {}) },
  });
  await audit(tx, { ...ctx, tenantId: id }, { action: 'password_reset', entity: 'user', recordId: owner.id, after: { phoneCodeOff } });
  await asPlatform(tx, ctx);
  return { loginId: owner.loginId };
}

// ---- Platform defaults (used by companies that have no value of their own) ----

export async function readPlatformSettings(tx: Tx) {
  const settings = await getPlatformSettings(tx);
  const mods = await tx.platformSetting.findUnique({ where: { key: 'enabledModules' } });
  return { settings, enabledModules: (mods?.value as string[] | undefined) ?? [...MODULE_KEYS] };
}

export async function savePlatformSettings(tx: Tx, ctx: AuthCtx, input: { settings?: Record<string, unknown>; enabledModules?: string[] }) {
  const before = await readPlatformSettings(tx);
  for (const { key, value } of cleanSettings(input.settings, 'platform')) {
    await tx.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }
  if (input.enabledModules) {
    const value = cleanModules(input.enabledModules);
    await tx.platformSetting.upsert({ where: { key: 'enabledModules' }, create: { key: 'enabledModules', value }, update: { value } });
  }
  const after = await readPlatformSettings(tx);
  await audit(tx, ctx, { action: 'update', entity: 'platform_settings', before, after });
  return after;
}

// ---- Themes ----

export interface ThemeInput { key: string; name: string; tokens: Record<string, string>; sort?: number; isActive?: boolean }

const cleanTokens = (tokens: Record<string, string>) => {
  const out: Record<string, string> = {};
  for (const k of THEME_TOKEN_KEYS) {
    const v = String(tokens[k] ?? '').trim();
    if (!/^#[0-9a-fA-F]{3,8}$/.test(v)) throw badRequest(`Colour "${k}" must look like #1a2b3c.`);
    out[k] = v;
  }
  for (const k of THEME_OPTIONAL_TOKEN_KEYS) {
    const v = String(tokens[k] ?? '').trim();
    if (!v) continue;
    if (!/^#[0-9a-fA-F]{6}$/.test(v)) throw badRequest(`Colour "${k}" must look like #1a2b3c, or be left empty.`);
    out[k] = v;
  }
  return out;
};

export const listThemes = (tx: Tx) => tx.theme.findMany({ orderBy: [{ sort: 'asc' }, { name: 'asc' }] });

export async function saveTheme(tx: Tx, ctx: AuthCtx, id: string | null, input: ThemeInput) {
  const data = { key: input.key, name: input.name, tokens: cleanTokens(input.tokens), sort: input.sort ?? 0, isActive: input.isActive ?? true };
  const before = id ? await tx.theme.findUnique({ where: { id } }) : null;
  if (id && !before) throw notFound('Theme');
  const theme = id ? await tx.theme.update({ where: { id }, data }) : await tx.theme.create({ data });
  await audit(tx, ctx, { action: id ? 'update' : 'create', entity: 'theme', recordId: theme.id, before, after: theme });
  return theme;
}

export async function deleteTheme(tx: Tx, ctx: AuthCtx, id: string) {
  const theme = await tx.theme.findUnique({ where: { id } });
  if (!theme) throw notFound('Theme');
  const users = await tx.user.count({ where: { themeKey: theme.key } });
  if (users) throw inUse(`${users} user${users === 1 ? ' uses' : 's use'} this theme. Switch it off instead of deleting it.`);
  if ((await getPlatformSettings(tx)).defaultTheme === theme.key) throw inUse('This is the default theme. Pick another default first.');
  await tx.theme.delete({ where: { id } });
  await audit(tx, ctx, { action: 'delete', entity: 'theme', recordId: id, before: theme });
}
