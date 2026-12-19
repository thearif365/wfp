import type { Prisma } from '@prisma/client';
import { fiscalYearOf, formatDocNumber, DOC_SERIES } from '@wfp/shared';
import type { DbCtx, Tx } from '../../db/prisma';
import { audit } from '../../services/audit';
import { getSetting } from '../../services/settings';
import { badRequest, notFound } from '../../utils/errors';
import { todayIn } from '@wfp/shared';

/* ------------------------------------------------------------------ Document number formats */

/**
 * Number formats per document series (Super Administrator). A format must keep {PREFIX}, {SITE}, {YY} or {YYYY} and {SEQ}:
 * the counter runs per type, site and financial year, so leaving one out would let two documents get the same number.
 * Only the order and the separators change. Prefixes must differ between types. Saved numbers never change.
 */
export interface NumberFormatInput { prefix: string; format: string; padding: number }

export function checkFormat(input: NumberFormatInput) {
  const prefix = input.prefix.trim().toUpperCase();
  const format = input.format.trim();
  if (!/^[A-Z0-9]{1,8}$/.test(prefix)) throw badRequest('Prefix: 1 to 8 letters or digits.');
  if (!Number.isInteger(input.padding) || input.padding < 1 || input.padding > 10) throw badRequest('Digits in the number: 1 to 10.');
  for (const [token, words] of [['{PREFIX}', 'the prefix'], ['{SITE}', 'the site code'], ['{SEQ}', 'the running number']] as const) {
    if (!format.includes(token)) throw badRequest(`The format must include ${token} (${words}).`);
  }
  if (!format.includes('{YY}') && !format.includes('{YYYY}')) throw badRequest('The format must include {YY} or {YYYY} (the financial year).');
  const rest = format.replace(/\{(PREFIX|SITE|YYYY|YY|SEQ)\}/g, '');
  if (!/^[-/._ ]*$/.test(rest)) throw badRequest('Between the parts use only - / . _ or a space.');
  if (format.length > 60) throw badRequest('The format is too long.');
  return { prefix, format, padding: input.padding };
}

/** Number series with their format and the next number in a site (default: the first one) this financial year. */
export async function listNumberFormats(tx: Tx, tenantId: string, siteId?: string) {
  const [types, site, startMonth, tz] = await Promise.all([
    tx.docSeries.findMany(),
    siteId ? tx.site.findUnique({ where: { id: siteId } }) : tx.site.findFirst({ where: { isActive: true }, orderBy: { code: 'asc' } }),
    getSetting(tx, tenantId, 'fiscalYearStartMonth'),
    getSetting(tx, tenantId, 'timezone'),
  ]);
  const year = fiscalYearOf(todayIn(String(tz || 'Asia/Karachi')), Number(startMonth) || 1);
  const seqs = site ? await tx.numberSequence.findMany({ where: { siteId: site.id, fiscalYear: year } }) : [];
  const order = DOC_SERIES.map((v) => v.code as string);
  return {
    site: site ? { id: site.id, code: site.code, name: site.name } : null, fiscalYear: year,
    types: types.sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code)).map((t) => {
      const last = seqs.find((s) => s.series === t.code)?.lastNumber ?? 0;
      return {
        code: t.code, name: t.name, prefix: t.prefix, format: t.format, padding: t.padding, used: last,
        next: site ? formatDocNumber(t.format, t.prefix, site.code, year, last + 1, t.padding) : null,
      };
    }),
  };
}

export async function updateNumberFormat(tx: Tx, ctx: DbCtx, code: string, input: NumberFormatInput) {
  const before = await tx.docSeries.findUnique({ where: { tenantId_code: { tenantId: ctx.tenantId!, code } } });
  if (!before) throw notFound('Number series');
  const clean = checkFormat(input);
  const clash = await tx.docSeries.findFirst({ where: { prefix: { equals: clean.prefix, mode: 'insensitive' }, code: { not: code } } });
  if (clash) throw badRequest(`${clash.name} already uses the prefix ${clean.prefix}. Pick another one.`);
  const after = await tx.docSeries.update({ where: { id: before.id }, data: clean });
  await audit(tx, ctx, { action: 'update', entity: 'number_series', recordId: before.id, before, after });
  return after;
}

/* ------------------------------------------------------------------ Audit log */

/** UTC instant of local midnight at the start of an ISO date in a time zone. */
export function zonedStart(iso: string, timeZone: string) {
  const guess = Date.parse(`${iso}T00:00:00Z`);
  const offset = (t: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) - t;
  };
  try { return new Date(guess - offset(guess - offset(guess))); } catch { return new Date(guess); }
}

export interface AuditQuery {
  from?: string; to?: string; entity?: string; action?: string; userId?: string; q?: string; page?: number;
  /** Platform owner only: a company id, or "platform" for platform-level rows. */
  companyId?: string;
}
const PAGE = 100;

/**
 * Who changed what and when. A Super Administrator sees their company's rows, never the platform
 * owner's work in the company (row-level security, audit_logs_sel); the platform owner sees every row, by
 * company or the platform's own. Newest first, 100 a page.
 */
export async function listAudit(tx: Tx, q: AuditQuery, timeZone: string, platform = false) {
  const where: Prisma.AuditLogWhereInput = {
    entity: q.entity || undefined, action: q.action || undefined, userId: q.userId || undefined,
    createdAt: {
      gte: q.from ? zonedStart(q.from, timeZone) : undefined,
      lt: q.to ? new Date(zonedStart(q.to, timeZone).getTime() + 86_400_000) : undefined,
    },
    OR: q.q ? [{ recordId: { contains: q.q, mode: 'insensitive' } }, { entity: { contains: q.q, mode: 'insensitive' } }, { action: { contains: q.q, mode: 'insensitive' } }] : undefined,
  };
  if (platform && q.companyId) where.tenantId = q.companyId === 'platform' ? null : q.companyId;
  const page = Math.max(1, q.page ?? 1);
  const [total, rows, entities] = await Promise.all([
    tx.auditLog.count({ where }),
    tx.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PAGE, take: PAGE }),
    tx.auditLog.findMany({ distinct: ['entity'], select: { entity: true }, orderBy: { entity: 'asc' }, where: platform ? (q.companyId ? { tenantId: where.tenantId } : undefined) : undefined }),
  ]);
  const ids = <K extends 'userId' | 'siteId' | 'tenantId'>(k: K) => [...new Set(rows.map((r) => r[k]).filter((x): x is string => !!x))];
  const [users, sites, companies] = await Promise.all([
    tx.user.findMany({ where: { id: { in: ids('userId') } }, select: { id: true, name: true, loginId: true } }),
    tx.site.findMany({ where: { id: { in: ids('siteId') } }, select: { id: true, name: true } }),
    platform ? tx.company.findMany({ where: { id: { in: ids('tenantId') } }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  return {
    page, pageSize: PAGE, total, entities: entities.map((e) => e.entity),
    rows: rows.map((r) => {
      const u = users.find((x) => x.id === r.userId);
      return {
        id: r.id, at: r.createdAt.toISOString(), action: r.action, entity: r.entity, recordId: r.recordId,
        user: u ? `${u.name} (${u.loginId})` : r.userId ? (platform ? 'Platform owner or a removed user' : 'A removed user') : null, userId: r.userId,
        site: sites.find((b) => b.id === r.siteId)?.name ?? null,
        company: platform ? (r.tenantId ? companies.find((c) => c.id === r.tenantId)?.name ?? 'Removed company' : 'Platform') : undefined,
        before: r.before, after: r.after,
      };
    }),
  };
}
