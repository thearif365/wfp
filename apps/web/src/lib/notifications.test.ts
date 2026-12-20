import { formatDate } from '@wfp/shared';
import { describe, expect, it } from 'vitest';
import { whenText } from './notifications';

const fmt = {
  date: (iso: string | null | undefined) => formatDate(iso, 'DD/MM/YYYY'),
  dayOf: (iso: string) => formatDate(iso.slice(0, 10), 'DD/MM/YYYY'),
  dateTime: (iso: string) => `${formatDate(iso.slice(0, 10), 'DD/MM/YYYY')} ${iso.slice(11, 16)}`,
  today: () => '2026-12-21',
};
const now = Date.parse('2026-12-21T15:00:00Z');

describe('when a notification came', () => {
  it('in English and Urdu', () => {
    expect(whenText('2026-12-21T14:59:30Z', now, 'en', fmt)).toBe('Just now');
    expect(whenText('2026-12-21T14:59:30Z', now, 'ur', fmt)).toBe('ابھی');
    expect(whenText('2026-12-21T14:59:00Z', now, 'en', fmt)).toBe('1 minute ago');
    expect(whenText('2026-12-21T14:35:00Z', now, 'en', fmt)).toBe('25 minutes ago');
    expect(whenText('2026-12-21T14:35:00Z', now, 'ur', fmt)).toBe('25 منٹ پہلے');
    expect(whenText('2026-12-21T09:05:00Z', now, 'en', fmt)).toBe('Today 09:05');
    expect(whenText('2026-12-21T09:05:00Z', now, 'ur', fmt)).toBe('آج 09:05');
    expect(whenText('2026-12-19T09:05:00Z', now, 'en', fmt)).toBe('19/12/2026 09:05');
  });
});
