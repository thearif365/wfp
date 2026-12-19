import argon2 from 'argon2';
import type { User } from '@prisma/client';
import { withContext, type DbCtx, type Tx } from '../../db/prisma';
import { signToken, type AuthCtx } from '../../middleware/auth';
import { audit } from '../../services/audit';
import { readBrand } from '../../services/brand';
import { base32, cleanCode, decrypt, encrypt, hashRecovery, matchCode, newRecoveryCodes, newSecret, setupLink } from '../../services/phone-code';
import { signInRules } from '../../services/settings';
import { AppError, badRequest } from '../../utils/errors';

/** Nothing of the phone code left on the account. */
export const PHONE_CODE_OFF = { totpSecret: null, totpPending: null, totpEnabledAt: null, totpLastStep: 0, recoveryCodes: [] as string[] };

/** The user's row, held until the transaction ends: tries sent at the same moment are counted one after the other. */
export async function lockUser(tx: Tx, id: string): Promise<User> {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
  return tx.user.findUniqueOrThrow({ where: { id } });
}

export const lockedError = (until: Date) => {
  const mins = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60000));
  return new AppError(423, 'locked', `Too many wrong tries. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
};

/** Counts a wrong password or code; too many in a row lock the account. `user` comes from lockUser. */
export async function countFailure(tx: Tx, ctx: DbCtx, user: User) {
  const rules = await signInRules(tx, user.tenantId);
  const failed = user.failedLogins + 1;
  const lock = failed >= rules.attempts;
  await tx.user.update({ where: { id: user.id }, data: { failedLogins: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + rules.minutes * 60000) : undefined } });
  await audit(tx, ctx, { action: 'login_failed', entity: 'user', recordId: user.id });
}

/**
 * Checks a code from the phone, or a recovery code, for a user from lockUser. Each works once.
 * Returns the problem instead of throwing, so the counted failure is saved: throw it after the transaction.
 */
export async function checkCode(tx: Tx, ctx: DbCtx, user: User, typed: string, status = 400): Promise<AppError | null> {
  if (user.lockedUntil && user.lockedUntil > new Date()) return lockedError(user.lockedUntil);
  const code = cleanCode(typed);
  if (/^\d{6}$/.test(code)) {
    const secret = user.totpSecret && decrypt(user.totpSecret, user.id);
    if (!secret) return new AppError(409, 'code_unreadable', 'Codes from your phone cannot be checked any more. Use a recovery code, or ask your administrator to switch the phone code off.');
    const step = matchCode(secret, code, user.totpLastStep);
    if (step) { await tx.user.update({ where: { id: user.id }, data: { totpLastStep: step } }); return null; }
  } else {
    const hash = hashRecovery(code);
    if (user.recoveryCodes.includes(hash)) {
      const left = user.recoveryCodes.filter((h) => h !== hash);
      await tx.user.update({ where: { id: user.id }, data: { recoveryCodes: left } });
      await audit(tx, ctx, { action: 'recovery_code', entity: 'user', recordId: user.id, after: { left: left.length } });
      return null;
    }
  }
  await countFailure(tx, ctx, user);
  return new AppError(status, 'wrong_code', 'That code is wrong or was already used. Wait for the next code on your phone and try again.');
}

/** Runs work on your own account; a returned problem is thrown only after everything (such as a counted failure) is saved. */
async function own<T>(ctx: AuthCtx, fn: (tx: Tx, user: User) => Promise<T | AppError>): Promise<T> {
  const r = await withContext(ctx, async (tx) => fn(tx, await lockUser(tx, ctx.userId)));
  if (r instanceof AppError) throw r;
  return r;
}

/** Your password, counted like at sign-in, so a screen left open cannot be used to guess it. */
async function passwordWrong(tx: Tx, ctx: AuthCtx, user: User, password: string): Promise<AppError | null> {
  if (user.lockedUntil && user.lockedUntil > new Date()) return lockedError(user.lockedUntil);
  if (await argon2.verify(user.passwordHash, password)) return null;
  await countFailure(tx, ctx, user);
  return badRequest('Your password is wrong.');
}

/** Step 1: a new secret for the authenticator app. Nothing changes at sign-in until a code from the phone confirms it. */
export const startPhoneCode = (ctx: AuthCtx, password: string) => own(ctx, async (tx, user) => {
  if (user.totpEnabledAt) return badRequest('Your phone code is already on. Switch it off first to use another phone.');
  const wrong = await passwordWrong(tx, ctx, user, password);
  if (wrong) return wrong;
  const secret = newSecret();
  await tx.user.update({ where: { id: user.id }, data: { totpPending: encrypt(secret, user.id) } });
  return { key: base32(secret), link: setupLink(secret, (await readBrand(tx)).name, user.loginId) };
});

/** Step 2: a code from the phone switches it on. Other devices are signed out; the recovery codes are shown this once. */
export const confirmPhoneCode = (ctx: AuthCtx, typed: string) => own(ctx, async (tx, user) => {
  const secret = !user.totpEnabledAt && user.totpPending ? decrypt(user.totpPending, user.id) : null;
  if (!secret) return badRequest('Start again: show a new QR code.');
  const code = cleanCode(typed);
  const step = /^\d{6}$/.test(code) ? matchCode(secret, code) : null;
  if (!step) return badRequest('That code does not match. Check that your phone sets its time automatically, then type the code it shows now.');
  const { codes, hashes } = newRecoveryCodes();
  const saved = await tx.user.update({
    where: { id: user.id },
    data: { totpSecret: user.totpPending, totpPending: null, totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: hashes, failedLogins: 0, tokenVersion: { increment: 1 } },
  });
  await audit(tx, ctx, { action: 'phone_code_on', entity: 'user', recordId: user.id });
  return { recoveryCodes: codes, token: signToken(saved.id, saved.tokenVersion) };
});

/** Password and a code together, for the two changes below. */
async function bothWrong(tx: Tx, ctx: AuthCtx, user: User, password: string, code: string) {
  if (!user.totpEnabledAt) return badRequest('Your phone code is not on.');
  return (await passwordWrong(tx, ctx, user, password)) ?? (await checkCode(tx, ctx, user, code));
}

/** Switches your own phone code off (also the way to move to another phone). */
export const stopPhoneCode = (ctx: AuthCtx, password: string, code: string) => own(ctx, async (tx, user) => {
  const wrong = await bothWrong(tx, ctx, user, password, code);
  if (wrong) return wrong;
  await tx.user.update({ where: { id: user.id }, data: { ...PHONE_CODE_OFF, failedLogins: 0 } });
  await audit(tx, ctx, { action: 'phone_code_off', entity: 'user', recordId: user.id });
  return { ok: true };
});

/** Eight new recovery codes; the old ones stop working. */
export const renewRecoveryCodes = (ctx: AuthCtx, password: string, code: string) => own(ctx, async (tx, user) => {
  const wrong = await bothWrong(tx, ctx, user, password, code);
  if (wrong) return wrong;
  const { codes, hashes } = newRecoveryCodes();
  await tx.user.update({ where: { id: user.id }, data: { recoveryCodes: hashes, failedLogins: 0 } });
  await audit(tx, ctx, { action: 'recovery_codes_new', entity: 'user', recordId: user.id });
  return { recoveryCodes: codes };
});
