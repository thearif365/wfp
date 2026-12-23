import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../../config/env';
import { requireAuth } from '../../middleware/auth';
import { h, inCtx } from '../../utils/http';
import { SCREEN_SIZE_VALUES } from '@wfp/shared';
import { changePassword, login, loginWithPin, logout, me, setTheme, setScreenSize, setFavorites, setCreateMenu } from './auth.service';
import { confirmPhoneCode, renewRecoveryCodes, startPhoneCode, stopPhoneCode } from './phone-code.service';

export const authRouter = Router();

// Slows down password guessing from one address (on top of the per-account lockout).
const loginLimit = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, skip: () => env.NODE_ENV === 'test',
  message: { error: { code: 'too_many', message: 'Too many sign-in attempts. Wait a minute and try again.' } } });

authRouter.post('/login', loginLimit, h(async (req, res) => {
  const code = z.string().max(30).optional();
  // PIN sign-in (company rule keeperSignIn): mobile number and PIN instead of User ID and password.
  if (req.body && typeof req.body === 'object' && 'mobile' in req.body) {
    const body = z.object({ mobile: z.string().trim().min(1, 'Type your mobile number.').max(30), pin: z.string().min(1, 'Type your PIN.').max(20), code }).parse(req.body);
    res.json({ data: await loginWithPin(body.mobile, body.pin, body.code) });
    return;
  }
  const body = z.object({ loginId: z.string().min(1).max(60), password: z.string().min(1).max(100), code }).parse(req.body);
  res.json({ data: await login(body.loginId, body.password, body.code) });
}));

authRouter.use(requireAuth);

authRouter.post('/logout', h(async (req, res) => {
  await inCtx(req, (tx) => logout(tx, req.ctx!));
  res.json({ data: { ok: true } });
}));

authRouter.get('/me', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => me(tx, req.ctx!)) });
}));

authRouter.put('/me/theme', h(async (req, res) => {
  const { themeKey } = z.object({ themeKey: z.string().min(1) }).parse(req.body);
  await inCtx(req, (tx) => setTheme(tx, req.ctx!, themeKey));
  res.json({ data: { ok: true } });
}));

authRouter.put('/me/screen-size', h(async (req, res) => {
  const { screenSize } = z.object({ screenSize: z.enum(SCREEN_SIZE_VALUES, { message: 'Pick Normal, Compact or Large.' }) }).parse(req.body);
  await inCtx(req, (tx) => setScreenSize(tx, req.ctx!, screenSize));
  res.json({ data: { screenSize } });
}));

authRouter.put('/me/favorites', h(async (req, res) => {
  const { paths } = z.object({
    paths: z.array(z.string().max(100).regex(/^\/[A-Za-z0-9\-/]*$/, 'Not a page of the menu.')).max(40, 'At most 40 favourites.'),
  }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => setFavorites(tx, req.ctx!, paths)) });
}));

authRouter.put('/me/create-menu', h(async (req, res) => {
  const { keys } = z.object({ keys: z.array(z.string().regex(/^[a-z0-9-]{1,40}$/, 'Not a Create menu item.')).max(80) }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => setCreateMenu(tx, req.ctx!, keys)) });
}));

authRouter.put('/me/password', h(async (req, res) => {
  const body = z.object({ current: z.string().min(1), next: z.string() }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => changePassword(tx, req.ctx!, body.current, body.next)) });
}));

// Phone code at sign-in (your own account).
const password = z.string().min(1, 'Type your password.').max(100);
const code = z.string().trim().min(1, 'Type the code.').max(30);
authRouter.post('/me/phone-code/start', h(async (req, res) => {
  res.json({ data: await startPhoneCode(req.ctx!, z.object({ password }).parse(req.body).password) });
}));
authRouter.post('/me/phone-code/confirm', h(async (req, res) => {
  res.json({ data: await confirmPhoneCode(req.ctx!, z.object({ code }).parse(req.body).code) });
}));
authRouter.post('/me/phone-code/off', h(async (req, res) => {
  const body = z.object({ password, code }).parse(req.body);
  res.json({ data: await stopPhoneCode(req.ctx!, body.password, body.code) });
}));
authRouter.post('/me/phone-code/recovery', h(async (req, res) => {
  const body = z.object({ password, code }).parse(req.body);
  res.json({ data: await renewRecoveryCodes(req.ctx!, body.password, body.code) });
}));
