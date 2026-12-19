import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Segmented, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { EMPLOYEES } from '@/lib/employees';
import { useFormat } from '@/lib/format';

type Kind = 'details' | 'site' | 'pay' | 'document';
interface Change { label: string; from: string | null; to: string | null; as?: 'date' | 'money' }
interface Row { id: string; at: string; by: string; kind: Kind; text: string; changes: Change[] }
const KINDS: Record<Kind, string> = { details: 'Details', site: 'Sites', pay: 'Wages', document: 'Documents' };

/** The History tab: every change to this person's record, newest first, with who made it. */
export function History({ id }: { id: string }) {
  const fmt = useFormat();
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const data = useQuery({ queryKey: ['employees', 'history', id], queryFn: () => get<Row[]>(`${EMPLOYEES}/${id}/history`) });
  const rows = data.data ?? [];
  const kinds = (Object.keys(KINDS) as Kind[]).filter((k) => rows.some((r) => r.kind === k));
  const shown = rows.filter((r) => kind === 'all' || r.kind === kind);
  const show = (c: Change, v: string) => (c.as === 'date' ? fmt.date(v) : c.as === 'money' ? `${fmt.symbol} ${fmt.money(Number(v))}`.trim() : v);
  return (
    <section>
      {kinds.length > 1 && <div className="filters no-print"><Segmented label="Kind of change" value={kind} onChange={setKind} options={[{ value: 'all', label: 'All' }, ...kinds.map((k) => ({ value: k, label: KINDS[k] }))]} /></div>}
      <div className="table-wrap">
        <table className="grid phone-cards history">
          <thead><tr><th>When</th><th>What</th><th>By</th></tr></thead>
          <tbody>{shown.map((r) => (
            <tr key={r.id}>
              <td data-label="When" className="nowrap">{fmt.dateTime(r.at)}</td>
              <td className="card-title">
                <div className="cell-main">{r.text}</div>
                {r.changes.map((c) => (
                  <div key={c.label} className="cell-sub">{c.label}: {c.from && c.to ? `${show(c, c.from)} → ${show(c, c.to)}` : c.to ? show(c, c.to) : c.from ? `${show(c, c.from)}, now empty` : '-'}</div>
                ))}
              </td>
              <td data-label="By">{r.by}</td>
            </tr>
          ))}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!data.data && !rows.length} emptyText="Nothing has been changed on this record yet." />
      </div>
    </section>
  );
}
