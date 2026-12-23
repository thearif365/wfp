import { can, formatDate, hasRight, notificationText, type NotificationData, type NotificationKind } from '@wfp/shared';
import type { Tx } from '../db/prisma';
import { logger } from '../utils/logger';
import { everyonesAccess, type Member } from './access';
import { getSettings } from './settings';

/**
 * Notifications (Phase 4). One row per person; the app shows them under the bell.
 *  - notify() leaves out whoever did it, whoever switched that kind off (unless the company setting notifyOptOut says no),
 *    and whoever cannot see the site it is about.
 *  - A `key` makes it once only: the same key for the same person is skipped (e.g. an overdue day, checked every few minutes).
 *  - Other channels: addChannel({ key, wants, send }). Each notification the channel wants gets a delivery row, sent by
 *    sendDeliveries() from the scheduler, with up to MAX_TRIES tries. No channel is added yet: in the app needs none.
 */
export interface Notice { kind: NotificationKind; data: NotificationData; siteId?: string | null; link?: string | null; key?: string }
export interface Outgoing { userId: string; kind: NotificationKind; title: string; body: string; link: string | null }
export interface Channel {
  key: string;
  /** Should this person get this kind through the channel (e.g. has a phone number, has said yes)? */
  wants: (m: Member, kind: NotificationKind) => boolean;
  /** Throws when it could not be sent; it is tried again later. */
  send: (n: Outgoing) => Promise<void>;
}
const channels: Channel[] = [];
/** Adds a channel; returns a function that takes it away again (for tests). */
export function addChannel(c: Channel) {
  channels.push(c);
  return () => { const i = channels.indexOf(c); if (i >= 0) channels.splice(i, 1); };
}
export const MAX_TRIES = 5;

/** The people of a company, read once per change. */
export const members = everyonesAccess;

/** Who may approve attendance at a site. */
export const approversAt = (all: Member[], siteId: string) => all.filter((m) => can(m.access, 'attendance', 'view', siteId) && hasRight(m.access, 'attendance.approve', siteId));
/**
 * The timekeepers of a site: those named on it with a user who may enter there; when nobody is named, whoever may enter its
 * attendance and does not approve it (HR is told separately).
 */
export async function keepersAt(tx: Tx, all: Member[], siteId: string, today: string) {
  const enters = all.filter((m) => can(m.access, 'attendance', 'edit', siteId));
  const named = await tx.sitePerson.findMany({ where: { siteId, role: 'timekeeper', userId: { not: null }, OR: [{ toDate: null }, { toDate: { gte: new Date(today) } }] } });
  const ids = new Set(named.map((p) => p.userId));
  const keepers = enters.filter((m) => ids.has(m.id));
  return keepers.length ? keepers : enters.filter((m) => !hasRight(m.access, 'attendance.approve', siteId));
}

/** Sends one notification to each of `to`. `except`: who did it. Returns the number made. */
export async function notify(tx: Tx, tenantId: string, to: Member[], n: Notice, except?: string): Promise<number> {
  const optOut = to.length > 0 && String((await getSettings(tx, tenantId)).notifyOptOut ?? 'yes') !== 'no';
  const people = [...new Map(to.map((m) => [m.id, m])).values()].filter((m) =>
    m.id !== except && !(optOut && m.notificationsOff.includes(n.kind)) && (!n.siteId || can(m.access, 'attendance', 'view', n.siteId)));
  if (!people.length) return 0;
  const rows = people.map((m) => ({ tenantId, userId: m.id, kind: n.kind, data: n.data as object, link: n.link ?? null, siteId: n.siteId ?? null, key: n.key ?? null }));
  if (!channels.length) return (await tx.notification.createMany({ data: rows, skipDuplicates: true })).count;
  let made = 0;
  for (const [i, m] of people.entries()) {
    const fresh = await tx.notification.createManyAndReturn({ data: [rows[i]!], skipDuplicates: true, select: { id: true } });
    if (!fresh.length) continue;
    made += 1;
    const want = channels.filter((c) => c.wants(m, n.kind));
    if (want.length) await tx.notificationDelivery.createMany({ data: want.map((c) => ({ tenantId, notificationId: fresh[0]!.id, channel: c.key })) });
  }
  return made;
}

/** Marks as read the notifications with this key, for everybody: what they were about is done. */
export const settle = (tx: Tx, key: string) => tx.notification.updateMany({ where: { key, readAt: null }, data: { readAt: new Date() } });

/** Sends waiting deliveries of the company (inside its context). Returns how many went out. */
export async function sendDeliveries(tx: Tx, tenantId: string): Promise<number> {
  if (!channels.length) return 0;
  const waiting = await tx.notificationDelivery.findMany({ where: { status: 'waiting', channel: { in: channels.map((c) => c.key) } }, include: { notification: true }, orderBy: { createdAt: 'asc' }, take: 200 });
  if (!waiting.length) return 0;
  const format = String((await getSettings(tx, tenantId)).dateFormat);
  let sent = 0;
  for (const d of waiting) {
    const c = channels.find((x) => x.key === d.channel)!, n = d.notification;
    const words = notificationText(n.kind as NotificationKind, n.data as NotificationData, 'en', (iso) => formatDate(iso, format));
    try {
      await c.send({ userId: n.userId, kind: n.kind as NotificationKind, ...words, link: n.link });
      await tx.notificationDelivery.update({ where: { id: d.id }, data: { status: 'sent', sentAt: new Date(), attempts: { increment: 1 }, error: null } });
      sent += 1;
    } catch (e) {
      const tries = d.attempts + 1;
      logger.warn({ err: e, channel: c.key, delivery: d.id }, 'notification not sent');
      await tx.notificationDelivery.update({ where: { id: d.id }, data: { attempts: tries, status: tries >= MAX_TRIES ? 'failed' : 'waiting', error: String((e as Error)?.message ?? e).slice(0, 500) } });
    }
  }
  return sent;
}
