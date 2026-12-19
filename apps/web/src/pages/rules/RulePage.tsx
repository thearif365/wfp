import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ruleCategories, ruleDef, ruleFor, sayBefore, startValue } from '@wfp/shared';
import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, Field, FormDialog, FormGrid, PageHeader, Segmented, TableState } from '@/components/ui';
import { api, post } from '@/lib/api';
import { askConfirm } from '@/lib/confirm';
import { useFormat } from '@/lib/format';
import { FOR_WORDS, inForce, rowState, RULES_URL, useRules, type RuleRow } from '@/lib/rules';
import { toast } from '@/lib/toast';
import { RuleForm } from './RuleForm';

const NAMES = { labor: 'Labor', staff: 'Staff' };
interface Ending { row: RuleRow; lastDay: string; reason: string }

/** One rule: its value today, every value it has or will have and where, and the buttons to change it. */
export function RulePage() {
  const { key = '' } = useParams();
  const d = ruleDef(key);
  const qc = useQueryClient();
  const fmt = useFormat();
  const data = useRules();
  const [show, setShow] = useState<'live' | 'all'>('live');
  const [changing, setChanging] = useState(false);
  const [ending, setEnding] = useState<Ending | null>(null);
  const done = (text: string) => { setEnding(null); toast(text); void qc.invalidateQueries({ queryKey: ['rules'] }); };
  const end = useMutation({ mutationFn: (x: Ending) => post(`${RULES_URL}/${x.row.id}/end`, { lastDay: x.lastDay, reason: x.reason }), onSuccess: () => done('Saved.') });
  const remove = useMutation({ mutationFn: (id: string) => api(`${RULES_URL}/${id}`, { method: 'DELETE' }), onSuccess: () => done('Removed.') });
  if (!d) return <Navigate to="/rules" replace />;
  const b = data.data;
  if (!b) return data.error ? <ErrorText error={data.error} /> : <p className="muted">Loading…</p>;

  const own = b.rows.filter((r) => r.key === key);
  const rows = own.filter((r) => show === 'all' || rowState(r, b.today).live);
  const mayChange = (d.scopes.includes('company') && b.mayChangeCompany) || (d.scopes.includes('site') && [...b.sites, ...b.projects].some((p) => p.mayChange));
  const appliesTo = (r: RuleRow) => r.place + (r.category && !d.category ? `, ${FOR_WORDS[r.category].toLowerCase()}` : '');
  const reason = (r: RuleRow) => (r.resumed ? 'The earlier value again' : r.reason);
  const mayEnd = (r: RuleRow) => r.mayChange && !d.noEnd && r.to !== b.today && rowState(r, b.today).text === 'In force';
  const mayRemove = (r: RuleRow) => r.mayChange && !r.resumed && rowState(r, b.today).text === 'Planned';
  const buttons = rows.some((r) => mayEnd(r) || mayRemove(r));
  const excel = () => [
    ['Rule', 'For', 'Labor or staff', 'Value', 'Value before', 'First day', 'Last day', 'Reason', 'Reason it ended', 'Status', 'Set by', 'Set on'],
    ...rows.map((r) => [d.question, r.place, r.category ? NAMES[r.category] : 'Everybody', d.say(r.value), sayBefore(d, r.before), fmt.date(r.from), r.to ? fmt.date(r.to) : '', reason(r), r.note ?? '', rowState(r, b.today).text, r.by, fmt.dayOf(r.at)]),
  ];
  const takeBack = async (r: RuleRow) => {
    if (await askConfirm({ text: `Remove the change planned from ${fmt.date(r.from)} (${d.say(r.value)})?`, ok: 'Remove' })) remove.mutate(r.id);
  };

  return (
    <div className="report-page">
      <Link to="/rules" className="back-link no-print"><Icon name="ArrowLeft" size={16} />HR and Payroll Rules</Link>
      <PageHeader title={d.question} subtitle={[d.section, d.help].filter(Boolean).join(' · ')} actions={
        <>
          <ExportButtons name={d.question} rows={excel} disabled={!rows.length} />
          {mayChange && <button type="button" className="btn primary" onClick={() => setChanging(true)}><Icon name="Pencil" size={16} />Change</button>}
        </>
      } />
      <PrintHead title={d.question} details={[d.section, show === 'all' ? 'with history' : 'now and planned']} />

      <div className="rule-now">
        {ruleCategories(d).map((c) => {
          const a = ruleFor(inForce(own), key, { category: c }, b.today);
          return <div key={c}><span className="cell-sub">{NAMES[c]}, whole company, today</span><strong>{d.say(a.value)}</strong>{!a.rule && <span className="cell-sub">Starting value</span>}</div>;
        })}
      </div>

      {own.length > 0 && <div className="filters no-print">
        <Segmented label="Show" value={show} onChange={setShow} options={[{ value: 'live', label: 'Now and planned' }, { value: 'all', label: 'With history' }]} />
      </div>}
      <ErrorText error={remove.error} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards">
          <thead><tr><th>For</th><th>Value</th><th>First day</th><th>Last day</th><th>Reason</th><th>Set by</th><th>Status</th>{buttons && <th className="no-print" aria-label="Buttons" />}</tr></thead>
          <tbody>{rows.map((r) => {
            const s = rowState(r, b.today);
            return (
              <tr key={r.id}>
                <td className="card-title"><span className="cell-main">{appliesTo(r)}</span></td>
                <td data-label="Value">{d.say(r.value)}<div className="cell-sub">Before: {sayBefore(d, r.before)}</div></td>
                <td data-label="First day" className="nowrap">{fmt.date(r.from)}</td>
                <td data-label="Last day" className="nowrap">{r.to ? fmt.date(r.to) : <span className="muted">-</span>}</td>
                <td data-label="Reason">{reason(r)}{r.note && <div className="cell-sub">Ended: {r.note}</div>}</td>
                <td data-label="Set by">{r.by}<div className="cell-sub">{fmt.dayOf(r.at)}</div></td>
                <td data-label="Status"><Badge tone={s.tone}>{s.text}</Badge></td>
                {buttons && <td className="no-print"><div className="row-buttons">
                  {mayEnd(r) && <button type="button" className="btn small" onClick={() => { end.reset(); setEnding({ row: r, lastDay: b.today, reason: '' }); }}>End it</button>}
                  {mayRemove(r) && <button type="button" className="btn small" disabled={remove.isPending} onClick={() => void takeBack(r)}>Remove</button>}
                </div></td>}
              </tr>
            );
          })}</tbody>
        </table>
        <TableState empty={!rows.length} emptyText={own.length ? 'Nothing in force or planned: the starting value counts.'
          : `Nobody has changed this rule yet. The starting value counts: ${ruleCategories(d).map((c) => `${NAMES[c]}: ${d.say(startValue(d, c))}`).join('; ')}.`} />
      </div>

      {changing && <RuleForm book={b} def={d} onClose={() => setChanging(false)} />}
      <FormDialog open={!!ending} onClose={() => setEnding(null)} title="End this rule" subtitle={ending && `${appliesTo(ending.row)}: ${d.say(ending.row.value)}`} submitLabel="End it" busy={end.isPending} error={end.error}
        onSubmit={() => ending && end.mutate(ending)}>
        {ending && <FormGrid>
          <Field label="Last day" hint={ending.row.to ? 'After it the earlier value counts again.' : ending.row.scope === 'company' ? 'After it the starting value counts again.' : 'After it the next wider rule counts.'}>
            <input type="date" value={ending.lastDay} onChange={(e) => setEnding({ ...ending, lastDay: e.target.value })} /></Field>
          <Field label="Reason"><input value={ending.reason} maxLength={250} onChange={(e) => setEnding({ ...ending, reason: e.target.value })} /></Field>
        </FormGrid>}
      </FormDialog>
    </div>
  );
}
