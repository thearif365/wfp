import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { phoneCodeRequired, type UserRole } from '@wfp/shared';
import { env } from '../config/env';
import { setContext, withContext, type DbCtx } from '../db/prisma';
import { AppError, forbidden } from '../utils/errors';

/** The signed-in user, available as req.ctx on every protected route. */
export interface AuthCtx extends DbCtx {
  role: UserRole;
  loginId: string;
  name: string;
}

export interface TokenPayload { sub: string; tv: number }

export const signToken = (userId: string, tokenVersion: number) =>
  jwt.sign({ sub: userId, tv: tokenVersion } satisfies TokenPayload, env.JWT_SECRET, { algorithm: 'HS256', expiresIn: env.JWT_TTL as jwt.SignOptions['expiresIn'] });

const signedOut = () => new AppError(401, 'signed_out', 'Please sign in again.');

/**
 * Checks the sign-in token, then re-reads the user so that logout, a password change,
 * switching a user off or suspending the company take effect at once.
 */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw signedOut();
    let payload: TokenPayload;
    try { payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as unknown as TokenPayload; } catch { throw signedOut(); }

    const found = await withContext({ userId: payload.sub }, async (tx) => {
      const user = await tx.user.findUnique({ where: { id: payload.sub } });
      if (!user?.tenantId) return { user, company: null, mustSetUp: false };
      await setContext(tx, { userId: user.id, tenantId: user.tenantId });
      // The company may ask for a phone code: until it is set up, only the person's own account pages answer.
      const rule = user.totpEnabledAt ? null : await tx.companySetting.findUnique({ where: { tenantId_key: { tenantId: user.tenantId, key: 'phoneCode' } } });
      return { user, company: await tx.company.findUnique({ where: { id: user.tenantId } }), mustSetUp: phoneCodeRequired(user.role, rule?.value) };
    });
    const { user, company, mustSetUp } = found;
    if (!user || !user.isActive || user.tokenVersion !== payload.tv) throw signedOut();
    if (company && company.status !== 'active') throw new AppError(403, 'company_suspended', 'Your company account is suspended. Please contact the platform owner.');
    if (mustSetUp && !req.originalUrl.startsWith('/api/v1/auth/')) throw new AppError(403, 'phone_code_setup', 'Your company asks for a phone code at sign-in. Set it up first.');

    req.ctx = {
      userId: user.id,
      tenantId: user.tenantId ?? undefined,
      platform: user.role === 'platform_owner',
      role: user.role as UserRole,
      loginId: user.loginId,
      name: user.name,
    };
    next();
  } catch (e) { next(e); }
};

/** Only these roles may use the route. */
export const requireRole = (...roles: UserRole[]): RequestHandler => (req, _res, next) =>
  next(req.ctx && roles.includes(req.ctx.role) ? undefined : forbidden());
