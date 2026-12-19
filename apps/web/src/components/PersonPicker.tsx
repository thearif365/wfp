import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { EmployeeCategory } from '@wfp/shared';
import { useState, type ReactNode } from 'react';
import { get } from '@/lib/api';
import { EMPLOYEES, type EmployeePage, type EmployeeRow } from '@/lib/employees';
import { Field } from './ui';

/** A name over something that is not one box (buttons): a real label would press the first button. */
export const Box = ({ label, full, children }: { label: string; full?: boolean; children: ReactNode }) => (
  <div className="field" role="group" aria-label={label} style={full ? { gridColumn: '1 / -1' } : undefined}><span className="field-label">{label}</span>{children}</div>
);

/** Find one person by name or number. `allowed` = only people who work at these sites. */
export function PersonPicker({ category, person, onPick, allowed, needed }: {
  category?: EmployeeCategory; person: Pick<EmployeeRow, 'name' | 'number'> & { site: { name: string } } | null; onPick: (e: EmployeeRow | null) => void; allowed?: string[]; needed?: boolean;
}) {
  const [find, setFind] = useState('');
  const q = find.trim();
  const list = useQuery({
    queryKey: ['employees', 'pick', category ?? '', q], enabled: q.length > 1 && !person, placeholderData: keepPreviousData,
    queryFn: () => get<EmployeePage>(`${EMPLOYEES}?${new URLSearchParams({ category: category ?? '', q, pageSize: '20' })}`),
  });
  if (person) {
    return <Box label="Person"><div className="picked-person"><span>{person.name} <span className="muted">{person.number}, {person.site.name}</span></span>
      <button type="button" className="link no-print" onClick={() => { setFind(''); onPick(null); }}>Pick someone else</button></div></Box>;
  }
  const rows = (list.data?.rows ?? []).filter((e) => !allowed || allowed.includes(e.site.id));
  return (
    <div className="field">
      <Field label="Person" needed={needed}><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name or number" /></Field>
      {q.length > 1 && (
        <div className="person-hits">
          {rows.slice(0, 8).map((e) => <button key={e.id} type="button" onClick={() => onPick(e)}><span>{e.name}</span><span className="cell-sub">{e.number} · {e.designation.name} · {e.site.name}</span></button>)}
          {!rows.length && !list.isFetching && <p className="muted small">Nobody found.</p>}
        </div>
      )}
    </div>
  );
}
