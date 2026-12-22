import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PAY_BASIS, type PayBasis, type PayItemRow, type PersonPayItems } from '@wfp/shared';
import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { Box } from '@/components/PersonPicker';
import { Badge, Field, FormDialog, Segmented } from '@/components/ui';
import { api, get, post } from '@/lib/api';
import { confirmDelete } from '@/lib/confirm';
import type { Employee } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { useList } from '@/lib/lists';
import { payItemsOf } from '@/lib/payroll';

type Box = { kind: 'add'; itemId: string; basis: PayBasis; amount: string; from: string; to: string; note: string } | { kind: 'end'; row: PayItemRow; lastDay: string };

/** A person's allowances and deductions, for whoever may see wages: each from a date, for every day paid or once a pay period. */
export function PayItems({ employee: e }: { employee: Employee }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const today = fmt.today();
  const data = useQuery({ queryKey: ['payroll', 'items', e.id], queryFn: () => get<PersonPayItems>(payItemsOf(e.id)) });
  const list = useList('pay_item');
  const [box, setBox] = useState<Box | null>(null);
  const reload = () => void qc.invalidateQueries({ queryKey: ['payroll'] });
  const save = useMutation({
    mutationFn: (b: Box) => (b.kind === 'add'
      ? post(payItemsOf(e.id), { itemId: b.itemId, basis: b.basis, amount: Number(b.amount), from: b.from, to: b.to || null, note: b.note || null })
      : post(`${payItemsOf(e.id)}/${b.row.id}/end`, { lastDay: b.lastDay })),
    onSuccess: () => { setBox(null); reload(); },
  });
  const remove = useMutation({ mutationFn: (rowId: string) => api(`${payItemsOf(e.id)}/${rowId}`, { method: 'DELETE' }), onSuccess: reload });
  const fits = (x: { extra: Record<string, unknown>; isActive: boolean }) => x.isActive && (!x.extra.category || x.extra.category === 'both' || x.extra.category === e.category);
  const choices = (list.data ?? []).filter(fits);
  const rows = data.data?.rows ?? [], may = !!data.data?.mayChange && e.status !== 'left';
  const now = (r: PayItemRow) => r.from <= today && (!r.to || r.to >= today);

  return (
    <section className="panel">
      <div className="section-row">
        <h2>Allowances and deductions</h2>
        {may && <button type="button" className="btn small no-print" onClick={() => { save.reset(); setBox({ kind: 'add', itemId: choices[0]?.id ?? '', basis: 'day', amount: '', from: today, to: '', note: '' }); }}>Add</button>}
      </div>
      {rows.length ? (
        <div className="table-wrap"><table className="grid">
          <thead><tr><th>What</th><th className="num">Amount</th><th>From</th><th>To</th>{may && <th className="no-print" aria-label="Buttons" />}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className={now(r) ? 'now' : 'muted'}>
              <td>{r.item.name} <Badge tone={r.item.kind === 'deduction' ? 'warn' : 'ok'}>{r.item.kind === 'deduction' ? 'Deduction' : 'Allowance'}</Badge>{r.note && <div className="cell-sub" dir="auto">{r.note}</div>}</td>
              <td className="num nowrap">{fmt.money(r.amount)}<div className="cell-sub">{r.basis === 'day' ? 'a day paid' : 'a pay period'}</div></td>
              <td className="nowrap">{fmt.date(r.from)}{r.from > today && <div className="cell-sub">Not yet in force</div>}</td>
              <td className="nowrap">{r.to ? fmt.date(r.to) : <span className="muted">No end</span>}</td>
              {may && <td className="no-print"><div className="row-buttons">
                {!r.to && <button type="button" className="btn small" onClick={() => { save.reset(); setBox({ kind: 'end', row: r, lastDay: today < r.from ? r.from : today }); }}>End</button>}
                <button type="button" className="icon-btn" aria-label={`Remove ${r.item.name} from ${fmt.date(r.from)}`}
                  onClick={() => void confirmDelete(`Remove ${r.item.name} from ${fmt.date(r.from)}? Do this only when it was entered by mistake. To stop it, choose End.`, () => remove.mutateAsync(r.id))}><Icon name="Trash2" size={16} /></button>
              </div></td>}
            </tr>
          ))}</tbody>
        </table></div>
      ) : <p className="muted">{data.isLoading ? 'Loading…' : 'None. Payroll pays the wage, overtime and one-off amounts only.'}</p>}

      <FormDialog open={!!box} onClose={() => setBox(null)} busy={save.isPending} error={save.error} doneText={box?.kind === 'end' ? 'Saved. It ends on that day.' : 'Saved.'}
        title={box?.kind === 'end' ? `End ${box.row.item.name}` : 'Add an allowance or deduction'}
        subtitle={box?.kind === 'add' ? 'A new amount for one already set ends the old one the day before.' : undefined}
        onSubmit={() => box && save.mutate(box)}>
        {box?.kind === 'add' && <>
          <Field label="What" needed hint={choices.length ? undefined : 'The list is empty. Add entries under Lists, Allowances and deductions.'}>
            <select value={box.itemId} onChange={(x) => setBox({ ...box, itemId: x.target.value })}>
              {choices.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.extra.kind === 'deduction' ? 'deduction' : 'allowance'})</option>)}
            </select>
          </Field>
          <Field label="Amount" needed><input type="number" min="0" step="0.01" value={box.amount} onChange={(x) => setBox({ ...box, amount: x.target.value })} /></Field>
          <Box label="How often" full><Segmented label="How often" value={box.basis} onChange={(basis) => setBox({ ...box, basis })}
            options={(Object.keys(PAY_BASIS) as PayBasis[]).map((k) => ({ value: k, label: PAY_BASIS[k] }))} /></Box>
          <Field label="From" needed><input type="date" value={box.from} min={e.joiningDate} onChange={(x) => setBox({ ...box, from: x.target.value })} /></Field>
          <Field label="To" hint="Leave empty for no end."><input type="date" value={box.to} min={box.from} onChange={(x) => setBox({ ...box, to: x.target.value })} /></Field>
          <Field label="Note" span="full"><input dir="auto" value={box.note} maxLength={250} onChange={(x) => setBox({ ...box, note: x.target.value })} /></Field>
        </>}
        {box?.kind === 'end' && <Field label="Last day" needed><input type="date" value={box.lastDay} min={box.row.from} onChange={(x) => setBox({ ...box, lastDay: x.target.value })} /></Field>}
      </FormDialog>
    </section>
  );
}
