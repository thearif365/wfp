import { useFormat } from '@/lib/format';
import { weekdayOf } from '@/lib/attendance';
import type { Language } from '@/lib/language';
import { SHELL_WORDS } from '@/lib/words';
import { Icon } from './Icon';

/** "Saturday" for a date like 2026-12-19, whatever time zone the computer is in. */
export const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });

/** Top bar: today in the company's time zone, the date that attendance and pay go by. */
export function TodayTag({ lang = 'en' }: { lang?: Language }) {
  const fmt = useFormat();
  const today = fmt.today();
  return <span className="today-tag" title={SHELL_WORDS[lang].today}><Icon name="Calendar" size={16} /><span lang={lang}>{lang === 'ur' ? weekdayOf(today, lang) : weekday(today)}</span><strong>{fmt.date(today)}</strong></span>;
}
