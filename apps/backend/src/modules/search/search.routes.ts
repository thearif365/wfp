import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth';
import { universalSearch } from '../../services/search';
import { h, inCtx } from '../../utils/http';

/** GET /api/v1/search?q=... : the universal search box. Returns only what the user may see. */
export const searchRouter = Router();

searchRouter.get('/search', requireAuth, h(async (req, res) => {
  const { q } = z.object({ q: z.string().max(100).default('') }).parse(req.query);
  res.json({ data: await inCtx(req, (tx) => universalSearch(tx, req.ctx!, q)) });
}));
