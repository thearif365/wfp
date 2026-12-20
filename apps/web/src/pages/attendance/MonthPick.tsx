import { Icon } from '@/components/Icon';
import { monthName, moveMonth } from '@/lib/attendance';

/** The month before, the month itself, the month after. Never a month to come. */
export function MonthPick({ month, last, onChange }: { month: string; last: string; onChange: (m: string) => void }) {
  return (
    <span className="month-pick" role="group" aria-label="Month">
      <button type="button" className="icon-btn" aria-label="Month before" title="Month before" onClick={() => onChange(moveMonth(month, -1))}><Icon name="ChevronLeft" /></button>
      <strong aria-live="polite">{monthName(month)}</strong>
      <button type="button" className="icon-btn" aria-label="Month after" title="Month after" disabled={month >= last} onClick={() => onChange(moveMonth(month, 1))}><Icon name="ChevronRight" /></button>
    </span>
  );
}
