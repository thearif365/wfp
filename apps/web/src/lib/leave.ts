import type { LeaveStatus } from '@wfp/shared';

export const LEAVE = '/api/v1/leave';
export const BALANCES = '/api/v1/leave/balances';
export const ADJUSTMENTS = '/api/v1/leave/adjustments';

export const LEAVE_WORDS: Record<LeaveStatus, { text: string; tone: 'ok' | 'warn' | 'neutral' }> = {
  pending: { text: 'Waiting', tone: 'warn' }, approved: { text: 'Approved', tone: 'ok' }, refused: { text: 'Refused', tone: 'neutral' }, cancelled: { text: 'Cancelled', tone: 'neutral' },
};
export const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** Days with up to two decimals, as people write them. */
export const dayCount = (n: number) => String(Math.round(n * 100) / 100);
export const thisMonth = (today: string) => today.slice(0, 7);
export const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
