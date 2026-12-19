import { useMutation, useQueryClient } from '@tanstack/react-query';
import { holidaySuggestions, type HolidaySuggestion } from '@wfp/shared';
import { useState } from 'react';
import { Badge, Field, FormDialog } from '@/components/ui';
import { post } from '@/lib/api';
import { HOLIDAYS, weekday, type HolidayBook } from '@/lib/calendar';
import { toast } from '@/lib/toast';

type Line = HolidaySuggestion & { on: boolean; there: boolean };
/** Already in the calendar, or past: offered without a tick. */
const linesOf = (b: HolidayBook, year: number): Line[] => holidaySuggestions(year).map((s) => {
  const there = b.rows.some((h) => h.scope === 'company' && ((h.from <= s.to && h.to >= s.from) || (h.name === s.name && h.from.startsWith(String(year)))));
  return { ...s, there, on: !there && !s.within && s.from >= b.today };
});

/** The usual public holidays of a year, to tick and correct before they are added. */
export function YearForm({ book: b, year: start, onClose }: { book: HolidayBook; year: number; onClose: (year?: number) => void }) {
  const qc = useQueryClient();
  const [year, setYear] = useState(start);
  const [lines, setLines] = useState(() => linesOf(b, start));
  const [none, setNone] = useState(false);
  const picked = lines.filter((l) => l.on);
  const save = useMutation({
    mutationFn: () => post(HOLIDAYS, { holidays: picked.map(({ on: _on, there: _there, within: _within, ...l }) => ({ ...l, scope: 'company' })) }),
    onSuccess: () => { toast(`${picked.length} ${picked.length === 1 ? 'holiday' : 'holidays'} added.`); void qc.invalidateQueries({ queryKey: ['holidays'] }); onClose(year); },
  });
  const set = (i: number, p: Partial<Line>) => setLines(lines.map((l, n) => (n === i ? { ...l, ...p } : l)));
  const now = Number(b.today.slice(0, 4));
  return (
    <FormDialog open size="lg" title="Fill a year" subtitle="Pakistan's usual public holidays. Tick the ones your company gives and correct the dates." onClose={() => onClose()} onSubmit={() => { setNone(!picked.length); if (picked.length) save.mutate(); }} busy={save.isPending} error={none && !picked.length ? new Error('Tick at least one holiday.') : save.error}
      submitLabel={`Add ${picked.length}`}>
      <Field label="Year"><select value={year} onChange={(e) => { const y = Number(e.target.value); setYear(y); setLines(linesOf(b, y)); save.reset(); }}>{[now, now + 1, now + 2].concat([now, now + 1, now + 2].includes(start) ? [] : [start]).map((y) => <option key={y}>{y}</option>)}</select></Field>
      <ul className="year-lines">
        {lines.map((l, i) => (
          <li key={`${l.name}${i}`}>
            <label><input type="checkbox" checked={l.on} onChange={(e) => set(i, { on: e.target.checked })} /><span><span className="cell-main">{l.name}</span> {l.expected && <Badge tone="warn">Expected date</Badge>}
              <span className="cell-sub">{weekday(l.from)}{l.there ? ' · already in the calendar' : l.within && ` · falls in ${l.within}`}</span></span></label>
            <span className="year-dates">
              <input type="date" aria-label={`${l.name}, first day`} value={l.from} onChange={(e) => e.target.value && set(i, { from: e.target.value, to: l.to < e.target.value ? e.target.value : l.to })} />
              <span>to</span>
              <input type="date" aria-label={`${l.name}, last day`} value={l.to} min={l.from} onChange={(e) => e.target.value && set(i, { to: e.target.value })} />
            </span>
          </li>
        ))}
      </ul>
      <p className="muted small">Dates that follow the moon are worked out and can be a day off. Correct them when the government announces the date, then switch off “only expected”.</p>
    </FormDialog>
  );
}
