import { DEFAULT_STATUSES, DEFAULT_NUMBER_FORMAT, DEFAULT_NUMBER_PADDING, LIST_KINDS, DOC_SERIES } from '@wfp/shared';
import type { Prisma } from '@prisma/client';
import type { Tx } from '../db/prisma';

/**
 * Gives a new company its starting data: default lists and number series.
 * Safe to re-run: existing entries are left as the owner changed them.
 * Called when the platform owner creates a company, and by the seed for every company (so new lists reach old ones).
 */
export async function provisionCompany(tx: Tx, tenantId: string) {
  for (const kind of LIST_KINDS) {
    let sort = 0;
    for (const d of kind.defaults) {
      const row = await tx.listItem.upsert({
        where: { tenantId_kind_code: { tenantId, kind: kind.key, code: d.code } },
        create: { tenantId, kind: kind.key, code: d.code, name: d.name, extra: d.extra ?? {}, sort: sort++ },
        update: {},
      });
      // Entries made before a later phase added extra fields get the missing defaults; values already set are kept.
      const have = (row.extra ?? {}) as Record<string, unknown>;
      const missing = Object.entries(d.extra ?? {}).filter(([k]) => have[k] === undefined);
      if (missing.length) await tx.listItem.update({ where: { id: row.id }, data: { extra: { ...have, ...Object.fromEntries(missing) } as Prisma.InputJsonObject } });
    }
  }
  // Only where there are none: a company that renamed or removed some keeps its own.
  if (!(await tx.attendanceStatus.count({ where: { tenantId } }))) await tx.attendanceStatus.createMany({ data: DEFAULT_STATUSES.map((s, sort) => ({ ...s, tenantId, sort })) });
  for (const v of DOC_SERIES) {
    await tx.docSeries.upsert({
      where: { tenantId_code: { tenantId, code: v.code } },
      create: { tenantId, code: v.code, name: v.name, prefix: v.code, format: DEFAULT_NUMBER_FORMAT, padding: DEFAULT_NUMBER_PADDING },
      update: {},
    });
  }
}

