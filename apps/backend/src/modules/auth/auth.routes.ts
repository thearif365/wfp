import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../../config/env';
import { requireAuth } from '../../middleware/auth';
import { h, inCtx } from '../../utils/http';
import { SCREEN_SIZE_VALUES } from '@wfp/shared';
import { changePassword, login, logout, me, setTheme, setScreenSize, setFavorites, setCreateMenu } from './auth.service';

export const authRouter = Router();

// Slows down password guessing from one address (on top of the per-account lockout).
const loginLimit = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, skip: () => env.NODE_ENV === 'test',
  message: { error: { code: 'too_many', message: 'Too many sign-in attempts. Wait a minute and try again.' } } });

authRouter.post('/login', loginLimit, h(async (req, res) => {
  const body = z.object({ loginId: z.string().min(1).max(60), password: z.string().min(1).max(100) }).parse(req.body);
  res.json({ data: await login(body.loginId, body.password) });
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
