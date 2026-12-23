import type { Request, RequestHandler, Response } from 'express';
import { withContext, type Tx } from '../db/prisma';

/** Wraps an async route so thrown errors reach the error handler. */
export const h = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res).catch(next); };

/** Runs fn in one transaction as the signed-in user (row-level security applies). */
export const inCtx = <T>(req: Request, fn: (tx: Tx) => Promise<T>, opts?: { timeout?: number }) => withContext(req.ctx!, fn, opts);
/** For the few heavy writes (a payroll of the whole company): a minute instead of 15 seconds before the transaction gives up. */
export const LONG = { timeout: 60000 };

/** Search text from ?q=, trimmed; undefined when empty. */
export const searchOf = (req: Request) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  return q || undefined;
};
