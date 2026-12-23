import { Prisma, PrismaClient } from '@prisma/client';
import { env } from '../config/env';

// The API only ever connects as the restricted application role (wfp_app, no BYPASSRLS).
export const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } }, ...(slowMs() ? { log: [{ emit: 'event' as const, level: 'query' as const }] } : {}) });
// SLOW_QUERY_MS=<ms>: every database query slower than that is written to the log, with how long it took (for finding what is slow).
function slowMs() { return Number(process.env.SLOW_QUERY_MS) || 0; }
if (slowMs()) (prisma as unknown as { $on: (e: 'query', cb: (q: Prisma.QueryEvent) => void) => void }).$on('query', (q) => {
  if (q.duration >= slowMs()) process.stderr.write(`slow query ${q.duration} ms: ${q.query.slice(0, 2000)}\n`);
});
export type Tx = Prisma.TransactionClient;

/** Who is acting. tenantId is empty for the platform owner outside a company. */
export interface DbCtx {
  userId: string;
  tenantId?: string;
  /** true only for a verified platform owner (set by the auth middleware in Phase 2). */
  platform?: boolean;
}

/**
 * Runs fn inside one database transaction with the company/user set for row-level security.
 * set_config(..., true) is transaction-local, so the context can never leak to another request
 * that later reuses the same pooled connection.
 */
export function withContext<T>(ctx: DbCtx, fn: (tx: Tx) => Promise<T>, opts: { timeout?: number } = {}): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await setContext(tx, ctx);
      return fn(tx);
    },
    { timeout: opts.timeout ?? 15000 },
  );
}

/**
 * Sets (or switches) the context inside a running transaction. Used by withContext, and by the
 * platform owner's "create company" which first creates the company, then works inside it.
 */
export async function setContext(tx: Tx, ctx: DbCtx) {
  await tx.$queryRaw`SELECT set_config('app.user_id', ${ctx.userId}, true),
                            set_config('app.tenant_id', ${ctx.tenantId ?? ''}, true),
                            set_config('app.platform', ${ctx.platform ? 'on' : ''}, true)`;
}

/** For this transaction only, lets whole-company work (deleting a company, restoring a backup) remove approved payrolls (004_payroll_guard.sql). */
export const unlockPayroll = (tx: Tx) => tx.$queryRaw`SELECT set_config('app.payroll_unlock', 'on', true)`;
