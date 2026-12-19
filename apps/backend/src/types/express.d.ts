import type { AuthCtx } from '../middleware/auth';

declare global {
  namespace Express {
    interface Request {
      /** Set by requireAuth: who is signed in. */
      ctx?: AuthCtx;
    }
  }
}

export {};
