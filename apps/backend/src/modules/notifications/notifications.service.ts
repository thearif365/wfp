import { forgetOldSends } from '../attendance/offline.service';
import { can, mayReceive, NOTIFICATION_KINDS, type NotificationKind, type NotificationRow } from '@wfp/shared';
import type { Prisma } from '@prisma/client';
import { withContext, type Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { loadAccess } from '../../services/access';
import { sendDeliveries } from '../../services/notify';
import { getSettings } from '../../services/settings';
import { logger } from '../../utils/logger';
import { AppError } from '../../utils/errors';
import { sweepOverdue } from '../attendance/notices';

/**
 * The bell: a person's own notifications. Nobody sees another person's, not even the Super Administrator.
 * One about a site the person no longer sees is hidden (not removed: it shows again if the site comes back).
 */
const PAGE_SIZE = 30;

async function mine(tx: Tx, ctx: AuthCtx): Promise<Prisma.NotificationWhereInput> {
  const a = await loadAccess(tx, ctx);
  const sites = a.sites.filter((s) => can(a, 'attendance', 'view', s.id)).map((s) => s.id);
  return { userId: ctx.userId, OR: [{ siteId: null }, { siteId: { in: sites } }] };
}
const row = (n: { id: string; kind: string; data: Prisma.JsonValue; link: string | null; createdAt: Date; readAt: Date | null }): NotificationRow =>
  ({ id: n.id, kind: n.kind as NotificationKind, data: n.data as NotificationRow['data'], link: n.link, createdAt: n.createdAt.toISOString(), readAt: n.readAt?.toISOString() ?? null });

export async function listMine(tx: Tx, ctx: AuthCtx, q: { unread?: boolean; page?: number; pageSize?: number }) {
  const where = await mine(tx, ctx), page = q.page ?? 1, pageSize = q.pageSize ?? PAGE_SIZE;
  const shown: Prisma.NotificationWhereInput = q.unread ? { AND: [where, { readAt: null }] } : where;
  const [unread, total, rows] = await Promise.all([
    tx.notification.count({ where: { AND: [where, { readAt: null }] } }),
    tx.notification.count({ where: shown }),
    tx.notification.findMany({ where: shown, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  return { unread, total, page, pageSize, rows: rows.map(row) };
}

/** Marks some, or all, as read (or unread again). Returns how many are left unread. */
export async function markRead(tx: Tx, ctx: AuthCtx, i: { ids?: string[]; all?: boolean; read?: boolean }) {
  const where = await mine(tx, ctx);
  if (i.all || i.ids?.length) {
    await tx.notification.updateMany({ where: { AND: [where, i.all ? {} : { id: { in: i.ids } }] }, data: { readAt: i.read === false ? null : new Date() } });
  }
  return { unread: await tx.notification.count({ where: { AND: [where, { readAt: null }] } }) };
}

/** The kinds this person could get, each with whether it is on. */
export async function preferences(tx: Tx, ctx: AuthCtx) {
  const a = await loadAccess(tx, ctx);
  const u = await tx.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { notificationsOff: true } });
  return NOTIFICATION_KINDS.filter((k) => mayReceive(a, k.key)).map((k) => ({ key: k.key, name: k.name, about: k.about, on: !u.notificationsOff.includes(k.key) }));
}

/** `off`: the kinds this person does not want. Kinds they cannot get anyway are kept as they were. Refused when the company says nobody may opt out. */
export async function setPreferences(tx: Tx, ctx: AuthCtx, off: NotificationKind[]) {
  if (ctx.tenantId && String((await getSettings(tx, ctx.tenantId)).notifyOptOut ?? 'yes') === 'no') {
    throw new AppError(409, 'not_allowed', 'The company has chosen that everyone gets every notification their rules send. Ask your Super Administrator.');
  }
  const now = await preferences(tx, ctx), u = await tx.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { notificationsOff: true } });
  const shown = new Set(now.map((k) => k.key as string));
  const keep = u.notificationsOff.filter((k) => !shown.has(k));
  await tx.user.update({ where: { id: ctx.userId }, data: { notificationsOff: [...new Set([...keep, ...off.filter((k) => shown.has(k))])] } });
  return preferences(tx, ctx);
}

// ---- In the background ----

const NOBODY = '00000000-0000-0000-0000-000000000000';
/** One company's round: overdue sheets, old notifications removed, other channels sent. Inside the company's context. */
export async function sweepCompany(tx: Tx, tenantId: string) {
  const made = await sweepOverdue(tx, tenantId);
  const keep = Number((await getSettings(tx, tenantId)).notifyKeepDays) || 90;
  const removed = (await tx.notification.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - keep * 86_400_000) } } })).count;
  const sent = await sendDeliveries(tx, tenantId);
  await forgetOldSends(tx, tenantId); // the record of marks sent from phones, after a month
  return { made, removed, sent };
}

let running = false;
/** Every five minutes in the running API, for each active company. Not started in tests. */
export function startNotificationScheduler() {
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const companies = await withContext({ userId: NOBODY, platform: true }, (tx) => tx.company.findMany({ where: { status: 'active' }, select: { id: true } }));
      for (const c of companies) {
        try { await withContext({ userId: NOBODY, tenantId: c.id }, (tx) => sweepCompany(tx, c.id), { timeout: 60_000 }); }
        catch (e) { logger.error({ err: e, company: c.id }, 'notification round failed'); }
      }
    } catch (e) {
      logger.error({ err: e }, 'notification round failed');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, 5 * 60_000);
  timer.unref();
  setTimeout(tick, 30_000).unref();
  return timer;
}
