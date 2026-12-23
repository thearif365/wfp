import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notificationText, type NotificationKind, type NotificationRow } from '@wfp/shared';
import { get, post } from './api';
import { useAuth } from './auth';
import { useFormat } from './format';
import { useLanguage } from './register';

/** The bell and the Notifications page. Read again every minute, and when the window comes back. */
export const NOTIFICATIONS = '/api/v1/notifications';
export interface NotificationPage { unread: number; total: number; page: number; pageSize: number; rows: NotificationRow[] }
export interface NotificationPref { key: NotificationKind; name: string; about: string; on: boolean }

/** Only people of a company have a bell. */
/** May this person switch off kinds of notifications? The company decides (business rule notifyOptOut). */
export function useMayOptOut() {
  const { me } = useAuth();
  return me?.settings.notifyOptOut !== 'no';
}

export function useHasBell() {
  const { me } = useAuth();
  return !!me?.company && me.role !== 'platform_owner';
}

export function useNotifications(query: string, enabled = true) {
  return useQuery({
    queryKey: ['notifications', query], queryFn: () => get<NotificationPage>(`${NOTIFICATIONS}?${query}`), enabled,
    refetchInterval: 60_000, refetchOnWindowFocus: true,
  });
}

/** Mark some or all read (or unread again); every list of them is read again. */
export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { ids?: string[]; all?: boolean; read?: boolean }) => post<{ unread: number }>(`${NOTIFICATIONS}/read`, i),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}

/** Title and words of a notification in the language picked on the register (English or Urdu). */
export function useNotificationWords() {
  const fmt = useFormat();
  const [lang] = useLanguage();
  return { lang, words: (n: NotificationRow) => notificationText(n.kind, n.data, lang, fmt.date) };
}

/** "5 minutes ago", "Today 14:05", or the date and time; in the language picked on the register. */
export function useWhen() {
  const fmt = useFormat();
  const [lang] = useLanguage();
  return (iso: string, now = Date.now()) => whenText(iso, now, lang, fmt);
}
type Fmt = Pick<ReturnType<typeof useFormat>, 'dayOf' | 'dateTime' | 'date' | 'today'>;
export function whenText(iso: string, now: number, lang: 'en' | 'ur', fmt: Fmt) {
  const ur = lang === 'ur', minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return ur ? 'ابھی' : 'Just now';
  if (minutes < 60) return ur ? `${minutes} منٹ پہلے` : minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
  if (fmt.dayOf(iso) === fmt.date(fmt.today())) return `${ur ? 'آج' : 'Today'} ${fmt.dateTime(iso).slice(-5)}`;
  return fmt.dateTime(iso);
}

export const usePreferences = () => useQuery({ queryKey: ['notifications', 'preferences'], queryFn: () => get<NotificationPref[]>(`${NOTIFICATIONS}/preferences`) });
