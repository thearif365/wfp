import { Icon } from '@/components/Icon';
import { monthName, moveMonth } from '@/lib/attendance';
import type { Language } from '@/lib/language';
import { LIST_WORDS } from '@/lib/words';

/** The month before, the month itself, the month after. Never a month to come. In Urdu the arrows point the other way. */
export function MonthPick({ month, last, onChange, lang = 'en' }: { month: string; last: string; onChange: (m: string) => void; lang?: Language }) {
  const w = LIST_WORDS[lang], ur = lang === 'ur';
  return (
    <span className="month-pick" role="group" aria-label={w.month}>
      <button type="button" className="icon-btn" aria-label={w.monthBefore} title={w.monthBefore} onClick={() => onChange(moveMonth(month, -1))}><Icon name={ur ? 'ChevronRight' : 'ChevronLeft'} /></button>
      <strong aria-live="polite">{monthName(month, lang)}</strong>
      <button type="button" className="icon-btn" aria-label={w.monthAfter} title={w.monthAfter} disabled={month >= last} onClick={() => onChange(moveMonth(month, 1))}><Icon name={ur ? 'ChevronLeft' : 'ChevronRight'} /></button>
    </span>
  );
}
