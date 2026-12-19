import type { Prisma } from '@prisma/client';
import type { DbCtx, Tx } from '../db/prisma';

export interface AuditEntry {
  action: string;
  entity: string;
  recordId?: string;
  siteId?: string;
  before?: unknown;
  after?: unknown;
}

const json = (v: unknown) => (v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));

/** Records who changed what, in the same transaction as the change. */
export async function audit(tx: Tx, ctx: DbCtx, e: AuditEntry) {
  await tx.auditLog.create({
    data: {
      tenantId: ctx.tenantId ?? null,
      // Work of the platform owner, also inside a company: the database hides these rows from every company user.
      byPlatform: !!ctx.platform,
      userId: ctx.userId || null,
      siteId: e.siteId,
      action: e.action,
      entity: e.entity,
      recordId: e.recordId,
      before: json(e.before),
      after: json(e.after),
    },
  });
}
