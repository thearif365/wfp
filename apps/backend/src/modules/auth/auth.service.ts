import argon2 from 'argon2';
import { normalizeMobile, passwordProblem, phoneCodeRequired, type Me, type UserRole } from '@wfp/shared';
import { prisma, withContext, type Tx } from '../../db/prisma';
import { signToken, type AuthCtx } from '../../middleware/auth';
import { loadAccess } from '../../services/access';
import { audit } from '../../services/audit';
import { getPlatformSettings, getSettings, signInRules } from '../../services/settings';
import { AppError, badRequest } from '../../utils/errors';
import { checkCode, countFailure, lockedError, lockUser } from './phone-code.service';

interface Found {
  id: string; tenant_id: string | null; role: string; is_active: boolean;
  locked_until: Date | null; failed_logins: number; token_version: number; company_status: string | null;
}
interface FoundUser extends Found { password_hash: string }
interface FoundMobile extends Found { pin_hash: string }
type Result = { token: string } | { phoneCode: true };

const wrongLogin = () => new AppError(401, 'wrong_login', 'User ID or password is wrong.');
const wrongPin = () => new AppError(401, 'wrong_pin', 'Mobile number or PIN is wrong.');

/** Finds the user through the sign-in function (the only way to read a user before anyone is signed in). */
export async function findLogin(loginId: string): Promise<FoundUser | undefined> {
  const rows = await prisma.$queryRaw<FoundUser[]>`SELECT * FROM auth_find_user(${loginId})`;
  return rows[0];
}

/**
 * Signs in with User ID + password, and the phone code when the person has one. Without a code the answer is
 * { phoneCode: true } and no token: the screen asks for it and sends all three again (nothing is kept in between).
 * Too many wrong passwords or codes in a row lock the account for a while.
 */
export async function login(loginId: string, password: string, code?: string): Promise<Result> {
  return signIn(await findLogin(loginId), (u) => argon2.verify(u.password_hash, password), wrongLogin, code);
}

/**
 * PIN sign-in: mobile number + 6-digit PIN, then the phone code as with a password. Works only where the company rule
 * keeperSignIn is "pin", and only for users (a Super Administrator never has a PIN). Wrong PINs count towards the same lock.
 */
export async function loginWithPin(mobile: string, pin: string, code?: string): Promise<Result> {
  const number = normalizeMobile(mobile);
  const rows = number ? await prisma.$queryRaw<FoundMobile[]>`SELECT * FROM auth_find_mobile(${number})` : [];
  return signIn(rows[0], (u) => argon2.verify(u.pin_hash, pin), wrongPin, code, async (tx, u) => {
    const off = () => new AppError(403, 'pin_off', 'Your company does not use PIN sign-in. Sign in with your User ID and password.');
    if (u.role !== 'user' || !u.tenant_id) return off();
    if (String((await getSettings(tx, u.tenant_id)).keeperSignIn ?? 'password') !== 'pin') return off();
    return null;
  });
}

/** The steps every sign-in shares: lock, secret, switched off, company suspended, an extra check, phone code, token. */
async function signIn<U extends Found>(u: U | undefined, verify: (u: U) => Promise<boolean>, wrong: () => AppError, code?: string,
  extra?: (tx: Tx, u: U) => Promise<AppError | null>): Promise<Result> {
  if (!u) throw wrong();
  const ctx = { userId: u.id, tenantId: u.tenant_id ?? undefined, platform: u.role === 'platform_owner' };

  if (u.locked_until && u.locked_until > new Date()) throw lockedError(u.locked_until);
  if (!(await verify(u))) {
    await withContext(ctx, async (tx) => countFailure(tx, ctx, await lockUser(tx, u.id)));
    throw wrong();
  }
  if (!u.is_active) throw new AppError(403, 'inactive', 'This account is switched off. Please ask your administrator.');
  if (u.company_status && u.company_status !== 'active') throw new AppError(403, 'company_suspended', 'Your company account is suspended. Please contact the platform owner.');

  const result = await withContext(ctx, async (tx) => {
    const refused = extra ? await extra(tx, u) : null;
    if (refused) return refused;
    const user = await lockUser(tx, u.id);
    if (user.totpEnabledAt) {
      if (!code) return { phoneCode: true as const };
      const bad = await checkCode(tx, ctx, user, code, 401);
      if (bad) return bad;
    }
    await tx.user.update({ where: { id: u.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
    await audit(tx, ctx, { action: 'login', entity: 'user', recordId: u.id, ...(extra ? { after: { with: 'pin' } } : {}) });
    return { token: signToken(u.id, user.tokenVersion) };
  });
  if (result instanceof AppError) throw result;
  return result;
}

/** Signing out ends every session of this user (all devices), by raising the token version. */
export async function logout(tx: Tx, ctx: AuthCtx) {
  await tx.user.update({ where: { id: ctx.userId }, data: { tokenVersion: { increment: 1 } } });
  await audit(tx, ctx, { action: 'logout', entity: 'user', recordId: ctx.userId });
}

/** Everything the app needs after sign-in: user, company, settings, theme, sites and permissions. */
export async function me(tx: Tx, ctx: AuthCtx): Promise<Me> {
  const user = await tx.user.findUniqueOrThrow({ where: { id: ctx.userId } });
  const company = ctx.tenantId ? await tx.company.findUnique({ where: { id: ctx.tenantId } }) : null;
  const settings = ctx.tenantId ? await getSettings(tx, ctx.tenantId) : await getPlatformSettings(tx);
  const { enabledModules, sites } = await loadAccess(tx, ctx);

  // Theme: the user's own choice, else the company default, else Light.
  const themes = await tx.theme.findMany({ where: { isActive: true }, orderBy: { sort: 'asc' } });
  const theme = themes.find((t) => t.key === user.themeKey) ?? themes.find((t) => t.key === settings.defaultTheme) ?? themes[0];

  return {
    role: user.role as UserRole,
    enabledModules,
    sites,
    user: { id: user.id, loginId: user.loginId, name: user.name, role: user.role as UserRole, themeKey: user.themeKey, screenSize: user.screenSize, favorites: user.navFavorites, createMenu: user.createMenu },
    company: company ? { id: company.id, code: company.code, name: company.name, isDemo: company.isDemo } : null,
    settings,
    phoneCode: { on: !!user.totpEnabledAt, required: phoneCodeRequired(user.role, settings.phoneCode), recoveryLeft: user.recoveryCodes.length },
    theme: theme ? { key: theme.key, name: theme.name, tokens: theme.tokens as Record<string, string> } : { key: 'light', name: 'Light', tokens: {} },
  };
}

export async function setTheme(tx: Tx, ctx: AuthCtx, themeKey: string) {
  const theme = await tx.theme.findUnique({ where: { key: themeKey } });
  if (!theme || !theme.isActive) throw badRequest('That theme is not available.');
  await tx.user.update({ where: { id: ctx.userId }, data: { themeKey } });
}

/** Your screen size (Normal, Compact or Large), saved on your account. */
export async function setScreenSize(tx: Tx, ctx: AuthCtx, screenSize: string) {
  await tx.user.update({ where: { id: ctx.userId }, data: { screenSize } });
}

/** Your starred menu pages, in order (Favourites at the top of the menu). Unknown pages are simply not shown. */
export async function setFavorites(tx: Tx, ctx: AuthCtx, paths: string[]) {
  const clean = [...new Set(paths)];
  await tx.user.update({ where: { id: ctx.userId }, data: { navFavorites: clean } });
  return clean;
}

/** The actions you picked for the Create menu (empty = everything you may make). */
export async function setCreateMenu(tx: Tx, ctx: AuthCtx, keys: string[]) {
  const clean = [...new Set(keys)];
  await tx.user.update({ where: { id: ctx.userId }, data: { createMenu: clean } });
  return clean;
}

/** Changes your own password. Other devices are signed out; this one gets a fresh token. */
export async function changePassword(tx: Tx, ctx: AuthCtx, current: string, next: string) {
  const user = await tx.user.findUniqueOrThrow({ where: { id: ctx.userId } });
  if (!(await argon2.verify(user.passwordHash, current))) throw badRequest('Your current password is wrong.');
  const problem = passwordProblem(next, (await signInRules(tx, ctx.tenantId)).minLength);
  if (problem) throw badRequest(problem);
  const updated = await tx.user.update({
    where: { id: ctx.userId },
    data: { passwordHash: await argon2.hash(next), tokenVersion: { increment: 1 } },
  });
  await audit(tx, ctx, { action: 'password', entity: 'user', recordId: ctx.userId });
  return { token: signToken(updated.id, updated.tokenVersion) };
}
