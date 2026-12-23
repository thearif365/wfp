import { useQueryClient } from '@tanstack/react-query';
import { can, type OfflinePack } from '@wfp/shared';
import { useEffect } from 'react';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { keepPack, onSentSheet, outboxOf, ready, refreshKept, sendWaiting } from '@/lib/offline';
import { sheetKey } from '@/lib/register';

const PACK_EVERY = 15 * 60_000, SEND_EVERY = 60_000;

/**
 * Keeps the phone ready for attendance without internet, while the app is open: the sheets of the open days (every 15 minutes, and when the
 * connection comes back), and sends the marks that wait (at once, every minute, and when the connection comes back). Shows nothing.
 */
export function OfflineKeeper() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const user = me?.user.id;
  const enters = !!me && can(me, 'attendance', 'edit');
  // Business rule offlineMode: the open days are kept only with 'full'; marks that already wait are always sent.
  const keepsDays = String(me?.settings.offlineMode ?? 'full') === 'full';

  useEffect(() => onSentSheet((s) => {
    qc.setQueryData(sheetKey(s.site.id, s.date, s.category), s);
    for (const k of ['pending', 'days', 'month', 'corrections', 'sites']) void qc.invalidateQueries({ queryKey: ['attendance', k] });
    if (user) void refreshKept(user, s);
  }), [qc, user]);

  useEffect(() => {
    if (!user || !enters) return;
    let stop = false;
    const pack = async () => { if (!keepsDays) return; try { const p = await get<OfflinePack>('/api/v1/attendance/offline'); if (!stop) await keepPack(p); } catch { /* no connection: keep the last one */ } };
    const send = async () => { await ready(); if (outboxOf(user).some((w) => w.state === 'waiting')) await sendWaiting(user); };
    // The signal is back: what was shown from the phone's copy is loaded again from the server.
    const back = () => { void send().then(pack); void qc.invalidateQueries({ queryKey: ['attendance'] }); void qc.invalidateQueries({ queryKey: ['me'] }); };
    void send().then(pack);
    const a = window.setInterval(() => void pack(), PACK_EVERY), b = window.setInterval(() => void send(), SEND_EVERY);
    window.addEventListener('online', back);
    return () => { stop = true; window.clearInterval(a); window.clearInterval(b); window.removeEventListener('online', back); };
  }, [user, enters, keepsDays, qc]);
  return null;
}
