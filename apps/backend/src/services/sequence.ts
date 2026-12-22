import { fiscalYearOf, formatDocNumber } from '@wfp/shared';
import type { Tx } from '../db/prisma';
import { notFound } from '../utils/errors';
import { getSetting } from './settings';

/**
 * Next number for a document series, site and financial year, e.g. "LP-HO-26-00007".
 * The counter is incremented with one atomic INSERT ... ON CONFLICT, so two people saving at the
 * same moment never get the same number. Must run inside withContext (same transaction as the document).
 */
/** `place` numbers a document that belongs to no one site (a payroll for a project or the company): its own counter and code. */
export async function nextDocNumber(tx: Tx, tenantId: string, typeCode: string, siteId: string | null, isoDate: string, place?: { id: string; code: string }): Promise<string> {
  const type = await tx.docSeries.findUnique({ where: { tenantId_code: { tenantId, code: typeCode } } });
  if (!type) throw notFound(`Number series ${typeCode}`);
  const site = place ?? (siteId ? await tx.site.findUnique({ where: { id: siteId } }) : null);
  if (!site) throw notFound('Site');

  const startMonth = Number(await getSetting(tx, tenantId, 'fiscalYearStartMonth')) || 1;
  const year = fiscalYearOf(isoDate, startMonth);

  const rows = await tx.$queryRaw<{ last_number: number }[]>`
    INSERT INTO number_sequences (tenant_id, series, site_id, fiscal_year, last_number)
    VALUES (${tenantId}::uuid, ${typeCode}, ${site.id}::uuid, ${year}, 1)
    ON CONFLICT (tenant_id, series, site_id, fiscal_year)
    DO UPDATE SET last_number = number_sequences.last_number + 1
    RETURNING last_number`;

  return formatDocNumber(type.format, type.prefix, site.code, year, rows[0].last_number, type.padding);
}
