import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ruleCategories, ruleDef, ruleFor, sayBefore, startValue } from '@wfp/shared';
import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, Field, FormDialog, FormGrid, PageHeader, Segmented, TableState, Toggle } from '@/components/ui';
import { api, post } from '@/lib/api';
import { askConfirm } from '@/lib/confirm';
import { useFormat } from '@/lib/format';
import { FOR_WORDS, inForce, mayApproveAt, REQUEST_WORDS, rowState, RULES_URL, saidWhere, useRules, type RuleRequestRow, type RuleRow, type Saved } from '@/lib/rules';
import { toast } from '@/lib/toast';
import { RuleForm } from './RuleForm';

const NAMES = { labor: 'Labor', staff: 'Staff' };
interface Ending { row: RuleRow; lastDay: string; reason: string; approve: boolean }

/** One rule: its value today, every value it has or will have and where, the changes that wait, and the buttons to change it. */
export function RulePage() {
  const { key = '' } = useParams();
  const d = ruleDef(key);
  const qc = useQueryClient();
  const fmt = useFormat();
  const data = useRules();
  const [show, setShow] = useState<'live' | 'all'>('live');
  const [changing, setChanging] = useState(false);
  const [ending, setEnding] = useState<Ending | null>(null);
  const [refusing, setRefusing] = useState<{ r: RuleRequestRow; note: string } | null>(null);
  const done = (text: string) => { toast(text); void qc.invalidateQueries({ queryKey: ['rules'] }); };
  const end = useMutation({
    mutationFn: (x: Ending) => post<Saved>(`${RULES_URL}/${x.row.id}/end`, { lastDay: x.lastDay, reason: x.reason, approve: x.approve }),
    onSuccess: (r) => { setEnding(null); done(r.waiting ? 'Sent for approval.' : 'Saved.'); },
  });
  const remove = useMutation({ mutationFn: (x: { id: string; approve: boolean }) => api<{ data: Saved }>(`${RULES_URL}/${x.id}?approve=${x.approve}`, { method: 'DELETE' }), onSuccess: (r) => done(r.data.waiting ? 'Sent for approval.' : 'Removed.') });
  const decide = useMutation({
    mutationFn: (x: { id: string; approve: boolean; note?: string }) => post(`${RULES_URL}/requests/${x.id}/decide`, { approve: x.approve, note: x.note }),
    onSuccess: (_r, x) => { if (x.approve) done('Approved.'); else { setRefusing(null); void qc.invalidateQueries({ queryKey: ['rules'] }); } },
  });
  const withdraw = useMutation({ mutationFn: (id: string) => post(`${RULES_URL}/requests/${id}/cancel`, {}), onSuccess: () => done('Withdrawn.') });
  if (!d) return <Navigate to="/rules" replace />;
  const b = data.data;
  if (!b) return data.error ? <ErrorText error={data.error} /> : <p className="muted">Loading…</p>;

  const own = b.rows.filter((r) => r.key === key);
  const rows = own.filter((r) => show === 'all' || rowState(r, b.today).live);
  const asked = b.requests.filter((r) => r.key === key);
  const requests = asked.filter((r) => show === 'all' || r.status === 'pending');
  const mayChange = (d.scopes.includes('company') && b.mayChangeCompany) || (d.scopes.includes('site') && [...b.sites, ...b.projects].some((p) => p.mayChange));
  const appliesTo = (r: Pick<RuleRow, 'place' | 'category'>) => r.place + (r.category && !d.category ? `, ${FOR_WORDS[r.category].toLowerCase()}` : '');
  const reason = (r: RuleRow) => (r.resumed ? 'The earlier value again' : r.reason);
  const mayEnd = (r: RuleRow) => r.mayChange && !d.noEnd && r.to !== b.today && rowState(r, b.today).text === 'In force';
  const mayRemove = (r: RuleRow) => r.mayChange && !r.resumed && rowState(r, b.today).text === 'Planned';
  const buttons = rows.some((r) => mayEnd(r) || mayRemove(r)) || requests.some((r) => r.mayDecide || r.mayCancel);
  const busy = decide.isPending || withdraw.isPending;
  const what = (r: RuleRequestRow) => (r.action === 'set' ? d.say(r.value) : r.action === 'end' ? `End: ${d.say(r.value)}` : `Remove the planned change: ${d.say(r.value)}`);
  const both = d.everybody ? ruleCategories(d).slice(0, 1) : ruleCategories(d);
  const excel = () => [
    ['Rule', 'For', 'Labor or staff', 'Value', 'Value before', 'First day', 'Last day', 'Reason', 'Reason it ended', 'Status', 'Set by', 'Set on', 'Decided by'],
    ...requests.map((r) => [d.question, r.place, r.category ? NAMES[r.category] : 'Everybody', what(r), r.now ? sayBefore(d, r.now) : '', fmt.date(r.from), r.to ? fmt.date(r.to) : '', r.reason, r.note ?? '', REQUEST_WORDS[r.status].text, r.by, fmt.dayOf(r.at), r.decidedBy ?? '']),
    ...rows.map((r) => [d.question, r.place, r.category ? NAMES[r.category] : 'Everybody', d.say(r.value), sayBefore(d, r.before), fmt.date(r.from), r.to ? fmt.date(r.to) : '', reason(r), r.note ?? '', rowState(r, b.today).text, r.by, fmt.dayOf(r.at), r.decidedBy ?? '']),
  ];
  const asks = (r: RuleRow) => b.approval && !mayApproveAt(b, saidWhere(r));
  const takeBack = async (r: RuleRow) => {
    const text = `Remove the change planned from ${fmt.date(r.from)} (${d.say(r.value)})?`;
    if (await askConfirm(asks(r) ? { text: `${text} Somebody else must approve it first.`, ok: 'Send for approval' } : { text, ok: 'Remove' })) remove.mutate({ id: r.id, approve: b.approval && !asks(r) });
  };
  const sayYes = async (r: RuleRequestRow) => {
    const days = r.action === 'end' ? `Last day ${fmt.date(r.to!)}.` : `From ${fmt.date(r.from)}${r.to ? ` to ${fmt.date(r.to)}` : ''}.`;
    if (await askConfirm({ text: `Approve for ${appliesTo(r)}: ${what(r)}? ${days}`, ok: 'Approve' })) decide.mutate({ id: r.id, approve: true });
  };

  return (
    <div className="report-page">
      <Link to="/rules" className="back-link no-print"><Icon name="ArrowLeft" size={16} />HR and Payroll Rules</Link>
      <PageHeader wideTitle title={d.question} subtitle={[d.section, d.help].filter(Boolean).join(' · ')} actions={
        <>
          <ExportButtons name={d.question} rows={excel} disabled={!rows.length && !requests.length} />
          {mayChange && <button type="button" className="btn primary" onClick={() => setChanging(true)}><Icon name="Pencil" size={16} />Change</button>}
        </>
      } />
      <PrintHead title={d.question} details={[d.section, show === 'all' ? 'with history' : 'now and planned']} />

      <div className="rule-now">
        {both.map((c) => {
          const a = ruleFor(inForce(own), key, { category: c }, b.today);
          return <div key={c}><span className="cell-sub">{d.everybody ? 'Whole company, today' : `${NAMES[c]}, whole company, today`}</span><strong>{d.say(a.value)}</strong>{!a.rule && <span className="cell-sub">Starting value</span>}</div>;
        })}
      </div>

      {own.length + asked.length > 0 && <div className="filters no-print">
        <Segmented label="Show" value={show} onChange={setShow} options={[{ value: 'live', label: 'Now and planned' }, { value: 'all', label: 'With history' }]} />
      </div>}
      <ErrorText error={remove.error ?? (refusing ? null : decide.error) ?? withdraw.error} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards rule-rows">
          <thead><tr><th>For</th><th>Value</th><th>First day</th><th>Last day</th><th>Reason</th><th>Set by</th><th>Status</th>{buttons && <th className="no-print" aria-label="Buttons" />}</tr></thead>
          <tbody>
            {requests.map((r) => (
              <tr key={r.id} className={r.status === 'pending' ? 'waits' : undefined}>
                <td className="card-title"><span className="cell-main">{appliesTo(r)}</span></td>
                <td data-label="Value">{what(r)}{r.now && <div className="cell-sub">Without it: {sayBefore(d, r.now)}</div>}</td>
                <td data-label="First day" className="nowrap">{fmt.date(r.from)}</td>
                <td data-label="Last day" className="nowrap">{r.to ? fmt.date(r.to) : <span className="muted">-</span>}</td>
                <td data-label="Reason">{r.reason}{r.note && <div className="cell-sub">Answer: {r.note}</div>}</td>
                <td data-label="Asked by">{r.by}<div className="cell-sub">{fmt.dayOf(r.at)}</div></td>
                <td data-label="Status"><Badge tone={REQUEST_WORDS[r.status].tone}>{REQUEST_WORDS[r.status].text}</Badge>{r.decidedBy && <div className="cell-sub">by {r.decidedBy}</div>}{r.needsOther && <div className="cell-sub">Someone else must approve it</div>}</td>
                {buttons && <td className="no-print"><div className="row-buttons">
                  {r.mayDecide && !r.needsOther && <button type="button" className="btn small primary" disabled={busy} onClick={() => void sayYes(r)}>Approve</button>}
                  {r.mayDecide && !r.needsOther && <button type="button" className="btn small" disabled={busy} onClick={() => { decide.reset(); setRefusing({ r, note: '' }); }}>Refuse</button>}
                  {r.mayCancel && <button type="button" className="btn small" disabled={busy} onClick={() => withdraw.mutate(r.id)}>Withdraw</button>}
                </div></td>}
              </tr>
            ))}
            {rows.map((r) => {
              const s = rowState(r, b.today);
              return (
                <tr key={r.id}>
                  <td className="card-title"><span className="cell-main">{appliesTo(r)}</span></td>
                  <td data-label="Value">{d.say(r.value)}<div className="cell-sub">Before: {sayBefore(d, r.before)}</div></td>
                  <td data-label="First day" className="nowrap">{fmt.date(r.from)}</td>
                  <td data-label="Last day" className="nowrap">{r.to ? fmt.date(r.to) : <span className="muted">-</span>}</td>
                  <td data-label="Reason">{reason(r)}{r.note && <div className="cell-sub">Ended: {r.note}</div>}</td>
                  <td data-label="Set by">{r.by}<div className="cell-sub">{fmt.dayOf(r.at)}</div>{r.decidedBy && <div className="cell-sub">Approved by {r.decidedBy}</div>}</td>
                  <td data-label="Status"><Badge tone={s.tone}>{s.text}</Badge></td>
                  {buttons && <td className="no-print"><div className="row-buttons">
                    {mayEnd(r) && <button type="button" className="btn small" onClick={() => { end.reset(); setEnding({ row: r, lastDay: b.today, reason: '', approve: true }); }}>End it</button>}
                    {mayRemove(r) && <button type="button" className="btn small" disabled={remove.isPending} onClick={() => void takeBack(r)}>Remove</button>}
                  </div></td>}
                </tr>
              );
            })}
          </tbody>
        </table>
        <TableState empty={!rows.length && !requests.length} emptyText={own.length ? 'Nothing in force or planned: the starting value counts.'
          : `Nobody has changed this rule yet. The starting value counts: ${both.map((c) => `${d.everybody ? '' : `${NAMES[c]}: `}${d.say(startValue(d, c))}`).join('; ')}.`} />
      </div>

      {changing && <RuleForm book={b} def={d} onClose={() => setChanging(false)} />}
      <FormDialog open={!!ending} onClose={() => setEnding(null)} title="End this rule" subtitle={ending && `${appliesTo(ending.row)}: ${d.say(ending.row.value)}`} busy={end.isPending} error={end.error}
        submitLabel={ending && b.approval && (asks(ending.row) || !ending.approve) ? 'Send for approval' : 'End it'} doneText={false}
        onSubmit={() => ending && end.mutate({ ...ending, approve: b.approval && !asks(ending.row) && ending.approve })}>
        {ending && <>
          <FormGrid>
            <Field label="Last day" needed hint={ending.row.to ? 'After it the earlier value counts again.' : ending.row.scope === 'company' ? 'After it the starting value counts again.' : 'After it the next wider rule counts.'}>
              <input type="date" value={ending.lastDay} onChange={(e) => setEnding({ ...ending, lastDay: e.target.value })} /></Field>
            <Field label="Reason" needed><input value={ending.reason} maxLength={250} onChange={(e) => setEnding({ ...ending, reason: e.target.value })} /></Field>
          </FormGrid>
          {b.approval && !asks(ending.row) && <Toggle checked={ending.approve} onChange={(v) => setEnding({ ...ending, approve: v })} text="Approve it now" />}
        </>}
      </FormDialog>
      <FormDialog open={!!refusing} onClose={() => setRefusing(null)} title="Refuse this change" subtitle={refusing && `${appliesTo(refusing.r)}: ${what(refusing.r)}`} submitLabel="Refuse" doneText="Refused." busy={decide.isPending} error={decide.error}
        onSubmit={() => refusing && decide.mutate({ id: refusing.r.id, approve: false, note: refusing.note })}>
        {refusing && <Field label="Why? (optional)"><input value={refusing.note} maxLength={250} onChange={(e) => setRefusing({ ...refusing, note: e.target.value })} /></Field>}
      </FormDialog>
    </div>
  );
}
