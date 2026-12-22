import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { can, type AdvancePage, type PayAdjustmentRow } from '@wfp/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { Badge, ErrorText } from '@/components/ui';
import { api, get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirmDelete } from '@/lib/confirm';
import type { Employee } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { ADVANCE_WORDS, ADVANCES, PAY_ADJUSTMENTS } from '@/lib/payroll';
import { OneOffForm } from '../payroll/OneOffForm';

/** A person's advances and the one-off amounts waiting for a payroll, for whoever may see payroll. */
export function PersonAdvances({ employee: e }: { employee: Employee }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const { me } = useAuth();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(0);
  const advances = useQuery({ queryKey: ['payroll', 'advances', 'person', e.id], queryFn: () => get<AdvancePage>(`${ADVANCES}?employeeId=${e.id}&state=all&pageSize=100`) });
  const oneOff = useQuery({ queryKey: ['payroll', 'one-off', 'person', e.id], queryFn: () => get<PayAdjustmentRow[]>(`${PAY_ADJUSTMENTS}?employeeId=${e.id}`) });
  const remove = useMutation({ mutationFn: (id: string) => api(`${PAY_ADJUSTMENTS}/${id}`, { method: 'DELETE' }), onSuccess: () => void qc.invalidateQueries({ queryKey: ['payroll'] }) });
  const may = can(me!, 'payroll', 'edit', e.site.id) && e.status !== 'left';
  const open = (advances.data?.rows ?? []).filter((a) => a.state !== 'cancelled');
  const amounts = (oneOff.data ?? []).slice(0, 10);

  return (
    <section className="panel">
      <div className="section-row">
        <h2>Advances and one-off amounts</h2>
        {may && <button type="button" className="btn small no-print" onClick={() => { setForm((n) => n + 1); setAdding(true); }}>Add amount</button>}
      </div>
      <ErrorText error={advances.error ?? oneOff.error ?? remove.error} />
      {open.length ? (
        <div className="table-wrap"><table className="grid">
          <thead><tr><th>Advance</th><th className="num">Amount</th><th className="num">Left</th><th>Status</th></tr></thead>
          <tbody>{open.map((a) => (
            <tr key={a.id}>
              <td><Link to={`/payroll/advances?${new URLSearchParams({ state: 'all', q: a.number, open: a.id })}`}><span className="code">{a.number}</span></Link><div className="cell-sub">{fmt.date(a.givenOn)}</div></td>
              <td className="num nowrap">{fmt.money(a.amount)}</td><td className="num nowrap">{fmt.money(a.left)}</td>
              <td><Badge tone={ADVANCE_WORDS[a.state].tone}>{ADVANCE_WORDS[a.state].text}</Badge></td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <p className="muted">No advances.</p>}
      {amounts.length > 0 && (
        <div className="table-wrap"><table className="grid">
          <thead><tr><th>For the payroll of</th><th className="num">Amount</th><th>Reason</th>{may && <th className="no-print" aria-label="Remove" />}</tr></thead>
          <tbody>{amounts.map((r) => (
            <tr key={r.id} className={r.used ? 'muted' : undefined}>
              <td className="nowrap">{fmt.date(r.forDate)}{r.used && <div className="cell-sub">In a payroll</div>}</td>
              <td className="num nowrap">{r.kind === 'deduction' ? '−' : '+'}{fmt.money(r.amount)}{r.item && <div className="cell-sub">{r.item.name}</div>}</td>
              <td dir="auto">{r.reason}</td>
              {may && <td className="no-print">{r.mayRemove && <button type="button" className="icon-btn" aria-label={`Remove the amount of ${fmt.date(r.forDate)}`}
                onClick={() => void confirmDelete('Remove this amount?', () => remove.mutateAsync(r.id))}><Icon name="Trash2" size={16} /></button>}</td>}
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <OneOffForm key={form} open={adding} person={{ id: e.id, name: e.name, category: e.category }} onClose={() => setAdding(false)} />
    </section>
  );
}
