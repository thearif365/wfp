import argon2 from 'argon2';
import { Prisma } from '@prisma/client';
import { COMPANY_SETTINGS, PLATFORM_ASSIGNED_SETTINGS, normalizeMobile, passwordProblem, pinProblem, permissionsFor, withCoreModules } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { audit, OWN_ACCOUNT_ACTIONS } from '../../services/audit';
import { PHONE_CODE_OFF } from '../auth/phone-code.service';
import { cleanSettings, getSettings, saveCompanySettings, signInRules } from '../../services/settings';
import { AppError, badRequest, forbidden, inUse, notFound } from '../../utils/errors';
import { checkNewLoginId } from '../platform/platform.service';

// Super Administrator work. Runs inside their own company (row-level security keeps it there).

// ---- Company profile and settings ----

export async function getCompany(tx: Tx, ctx: AuthCtx) {
  const company = await tx.company.findUniqueOrThrow({ where: { id: ctx.tenantId! } });
  const settings = await getSettings(tx, ctx.tenantId!);
  return {
    company,
    settings,
    // Platform-assigned settings are shown read-only; company settings can be changed (the view only when not locked).
    readOnly: [...PLATFORM_ASSIGNED_SETTINGS.map((s) => s.key), ...(settings.viewLock === true ? LOOK_KEYS : [])],
    editable: COMPANY_SETTINGS.map((s) => s.key).filter((k) => !(LOOK_KEYS.includes(k) && settings.viewLock === true)),
  };
}

/** Settings the platform owner's view lock (viewLock) freezes. */
const LOOK_KEYS = ['viewStyle', 'menuPlace'];

export interface CompanyProfileInput { name: string; address?: string | null; phone?: string | null; email?: string | null; settings?: Record<string, unknown> }

export async function updateCompany(tx: Tx, ctx: AuthCtx, input: CompanyProfileInput) {
  const before = await getCompany(tx, ctx);
  const settings = cleanSettings(input.settings, 'company');
  const changed = settings.find((s) => LOOK_KEYS.includes(s.key) && s.value !== before.settings[s.key]);
  if (changed && before.settings.viewLock === true) throw forbidden('The platform owner has locked the view (Classic or Modern) and the menu place.');
  await tx.company.update({ where: { id: ctx.tenantId! }, data: { name: input.name, address: input.address, phone: input.phone, email: input.email } });
  await saveCompanySettings(tx, ctx.tenantId!, settings);
  const after = await getCompany(tx, ctx);
  await audit(tx, ctx, { action: 'update', entity: 'company', recordId: ctx.tenantId, before: { ...before.company, settings: before.settings }, after: { ...after.company, settings: after.settings } });
  return after;
}

async function limitOf(tx: Tx, ctx: AuthCtx, key: 'maxUsers') {
  return Number((await getSettings(tx, ctx.tenantId!))[key]) || 0;
}

// ---- Users ----

export interface UserInput {
  loginId: string;
  name: string;
  /** Required for a new user; leave empty when editing to keep the current password. */
  password?: string;
  role: 'company_owner' | 'user';
  isActive?: boolean;
  /** Sites added later: give the rights they have in all their sites. */
  newSites?: boolean;
  /** Per site: the permission keys, e.g. ["leave.view", "leave.edit"]. Ignored for Super Administrators (they have all). */
  access: { siteId: string; permissions: string[] }[];
}

const publicUser = (u: { id: string; loginId: string; name: string; role: string; isActive: boolean; newSites: boolean; lastLoginAt: Date | null; lockedUntil: Date | null; totpEnabledAt: Date | null; mobile: string | null; pinHash: string | null; siteAccess?: { siteId: string; permissions: string[] }[] }) => ({
  id: u.id, loginId: u.loginId, name: u.name, role: u.role, isActive: u.isActive, newSites: u.newSites, lastLoginAt: u.lastLoginAt,
  phoneCode: !!u.totpEnabledAt,
  /** PIN sign-in: the mobile number, and whether a PIN is set (never the PIN). */
  mobile: u.pinHash ? u.mobile : null, pin: !!u.pinHash,
  locked: !!u.lockedUntil && u.lockedUntil > new Date(),
  access: (u.siteAccess ?? []).map((a) => ({ siteId: a.siteId, permissions: a.permissions })),
});

export async function listUsers(tx: Tx, ctx: AuthCtx, q?: string) {
  const users = await tx.user.findMany({
    // membership-scope: users of this company only (users also see their own row via RLS).
    where: { tenantId: ctx.tenantId!, ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { loginId: { contains: q, mode: 'insensitive' } }] } : {}) },
    include: { siteAccess: true },
    orderBy: { name: 'asc' },
  });
  return users.map(publicUser);
}

async function cleanAccess(tx: Tx, ctx: AuthCtx, role: UserInput['role'], access: UserInput['access']) {
  if (role === 'company_owner') return [];
  const company = await tx.company.findUniqueOrThrow({ where: { id: ctx.tenantId! } });
  const allowed = permissionsFor(withCoreModules(company.enabledModules)) as string[];
  const siteIds = new Set((await tx.site.findMany({ select: { id: true } })).map((b) => b.id));
  const out = new Map<string, string[]>();
  for (const a of access) {
    if (!siteIds.has(a.siteId)) throw badRequest('One of the sites no longer exists. Refresh the page.');
    const bad = a.permissions.filter((p) => !allowed.includes(p));
    if (bad.length) throw badRequest(`Not available for your company: ${bad.join(', ')}.`);
    if (a.permissions.length) out.set(a.siteId, [...new Set(a.permissions)]);
  }
  return [...out].map(([siteId, permissions]) => ({ siteId, permissions }));
}

async function writeAccess(tx: Tx, ctx: AuthCtx, userId: string, access: { siteId: string; permissions: string[] }[]) {
  await tx.userSite.deleteMany({ where: { userId } });
  for (const a of access) await tx.userSite.create({ data: { tenantId: ctx.tenantId!, userId, ...a } });
}

/** At least one active Super Administrator must remain, or nobody could manage the company. */
async function keepAnOwner(tx: Tx, ctx: AuthCtx, exceptId: string) {
  const others = await tx.user.count({ where: { tenantId: ctx.tenantId!, role: 'company_owner', isActive: true, id: { not: exceptId } } });
  if (!others) throw badRequest('The company needs at least one active Super Administrator.');
}

export async function createUser(tx: Tx, ctx: AuthCtx, input: UserInput) {
  const max = await limitOf(tx, ctx, 'maxUsers');
  if (max && (await tx.user.count({ where: { tenantId: ctx.tenantId!, isActive: true } })) >= max)
    throw new AppError(403, 'limit', `Your plan allows ${max} active user${max === 1 ? '' : 's'}. Ask the platform owner to raise the limit.`);
  const loginId = await checkNewLoginId(input.loginId);
  const problem = passwordProblem(input.password ?? '', (await signInRules(tx, ctx.tenantId)).minLength);
  if (problem) throw badRequest(problem);
  const access = await cleanAccess(tx, ctx, input.role, input.access);
  const user = await tx.user.create({
    data: { tenantId: ctx.tenantId!, loginId, name: input.name, role: input.role, isActive: input.isActive ?? true, newSites: input.newSites ?? false, passwordHash: await argon2.hash(input.password!) },
  });
  await writeAccess(tx, ctx, user.id, access);
  const after = { loginId, name: user.name, role: user.role, isActive: user.isActive, newSites: user.newSites, access };
  await audit(tx, ctx, { action: 'create', entity: 'user', recordId: user.id, after });
  return { id: user.id, ...after };
}

export async function updateUser(tx: Tx, ctx: AuthCtx, id: string, input: UserInput) {
  const existing = await tx.user.findFirst({ where: { id, tenantId: ctx.tenantId! }, include: { siteAccess: true } });
  if (!existing) throw notFound('User');
  const before = publicUser(existing);
  const isActive = input.isActive ?? existing.isActive;
  if (id === ctx.userId && (!isActive || input.role !== existing.role)) throw badRequest('You cannot switch off yourself or change your own role.');
  if (existing.role === 'company_owner' && (input.role !== 'company_owner' || !isActive)) await keepAnOwner(tx, ctx, id);

  let loginId = existing.loginId;
  if (input.loginId.trim().toLowerCase() !== existing.loginId) loginId = await checkNewLoginId(input.loginId);
  const data: Record<string, unknown> = { loginId, name: input.name, role: input.role, isActive, newSites: input.newSites ?? existing.newSites };
  if (input.role === 'company_owner') Object.assign(data, NO_PIN); // a Super Administrator always signs in with a password
  if (input.password) {
    const problem = passwordProblem(input.password, (await signInRules(tx, ctx.tenantId)).minLength);
    if (problem) throw badRequest(problem);
    data.passwordHash = await argon2.hash(input.password);
    data.failedLogins = 0;
    data.lockedUntil = null;
  }
  // Anything that changes what the user may do signs them out, so the change applies at once.
  if (input.password || !isActive || input.role !== existing.role || loginId !== existing.loginId) data.tokenVersion = { increment: 1 };
  const access = await cleanAccess(tx, ctx, input.role, input.access);
  const user = await tx.user.update({ where: { id }, data });
  await writeAccess(tx, ctx, id, access);
  const after = publicUser({ ...user, siteAccess: access });
  await audit(tx, ctx, { action: 'update', entity: 'user', recordId: id, before, after: { ...after, passwordChanged: !!input.password } });
  return after;
}

const NO_PIN = { mobile: null, pinHash: null };

/**
 * Gives a user a mobile number and a 6-digit PIN for PIN sign-in (company rule keeperSignIn = "pin"). Users only.
 * A new PIN signs them out everywhere and unlocks the account. The mobile number is unique on the whole platform.
 */
export async function setUserPin(tx: Tx, ctx: AuthCtx, id: string, input: { mobile: string; pin: string }) {
  const user = await tx.user.findFirst({ where: { id, tenantId: ctx.tenantId! } });
  if (!user) throw notFound('User');
  if (String((await getSettings(tx, ctx.tenantId!)).keeperSignIn ?? 'password') !== 'pin')
    throw badRequest('PIN sign-in is off. Switch it on under Company, Business rules, "How do timekeepers sign in?".');
  if (user.role !== 'user') throw badRequest('A Super Administrator signs in with a password only.');
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) throw badRequest('Type the mobile number with 10 to 15 digits, like 0300 1234567.');
  const problem = pinProblem(input.pin);
  if (problem) throw badRequest(problem);
  try {
    await tx.user.update({ where: { id }, data: { mobile, pinHash: await argon2.hash(input.pin), failedLogins: 0, lockedUntil: null, tokenVersion: { increment: 1 } } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
      throw new AppError(409, 'mobile_taken', 'Someone else already signs in with this mobile number. Use another number.');
    throw e;
  }
  await audit(tx, ctx, { action: 'pin_set', entity: 'user', recordId: id, before: { mobile: user.pinHash ? user.mobile : null }, after: { mobile } });
  return { mobile, pin: true };
}

/** Takes PIN sign-in away from a user; they sign in with User ID and password. */
export async function removeUserPin(tx: Tx, ctx: AuthCtx, id: string) {
  const user = await tx.user.findFirst({ where: { id, tenantId: ctx.tenantId! } });
  if (!user) throw notFound('User');
  if (!user.pinHash) throw badRequest('They have no PIN.');
  await tx.user.update({ where: { id }, data: { ...NO_PIN, tokenVersion: { increment: 1 } } });
  await audit(tx, ctx, { action: 'pin_off', entity: 'user', recordId: id, before: { mobile: user.mobile } });
}

/** Switches off a person's phone code (lost phone and recovery codes). They are signed out and sign in with the password alone. */
export async function userPhoneCodeOff(tx: Tx, ctx: AuthCtx, id: string) {
  const user = await tx.user.findFirst({ where: { id, tenantId: ctx.tenantId! } });
  if (!user) throw notFound('User');
  if (id === ctx.userId) throw badRequest('Switch your own phone code off on My profile.');
  if (!user.totpEnabledAt) throw badRequest('Their phone code is already off.');
  await tx.user.update({ where: { id }, data: { ...PHONE_CODE_OFF, tokenVersion: { increment: 1 } } });
  await audit(tx, ctx, { action: 'phone_code_off', entity: 'user', recordId: id });
}

/** Deletes a user who has never entered anything. Anyone who has must be switched off instead (keeps the history readable). */
export async function deleteUser(tx: Tx, ctx: AuthCtx, id: string) {
  const existing = await tx.user.findFirst({ where: { id, tenantId: ctx.tenantId! }, include: { siteAccess: true } });
  if (!existing) throw notFound('User');
  if (id === ctx.userId) throw badRequest('You cannot delete yourself.');
  if (existing.role === 'company_owner') await keepAnOwner(tx, ctx, id);
  const work = await tx.auditLog.count({ where: { userId: id, action: { notIn: OWN_ACCOUNT_ACTIONS } } });
  if (work) throw inUse('This user has already entered data, so they cannot be deleted. Switch them off instead.');
  if (await tx.sitePerson.count({ where: { userId: id } })) throw inUse('This user is named as running a site, so they cannot be deleted. Switch them off instead.');
  await tx.user.delete({ where: { id } });
  await audit(tx, ctx, { action: 'delete', entity: 'user', recordId: id, before: publicUser(existing) });
}
