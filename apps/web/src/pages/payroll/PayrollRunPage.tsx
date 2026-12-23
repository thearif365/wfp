import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BLOCKING, can, RUN_STEP_WORDS, RUN_WORDS, type EmployeeCategory, type PayrollItemDetail, type PayrollRunDetail, type RunProblem } from '@wfp/shared';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, Field, FormDialog, PageHeader, TableState } from '@/components/ui';
import { api, get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { askConfirm, confirmDelete } from '@/lib/confirm';
import { useFormat } from '@/lib/format';
import { PAYROLL_RUNS } from '@/lib/payroll';
import { toast } from '@/lib/toast';
import { placeOf } from './PayrollListPage';
import { printsFor, type PrintKind } from './PayrollPrintPage';
import { PAY, runPath, useCategory } from '@/lib/payroll-words';

const STATE_WORDS: Record<string, string> = { submitted: '', draft: 'Draft, not submitted', left: 'Draft, left out', missing: 'Nothing entered', none: '' };
const KIND_WORDS: Record<string, string> = { weekly: 'Weekly holiday', public: 'Public holiday', work: '' };
const PAID_SHOWN = ['finalized', 'paid', 'reversed'];

/** The steps that need a note: what the box asks, the button, and what is said when done. */
const NOTED = {
  'send-back': { title: 'Send the payroll back', label: 'What should be looked at again?', ok: 'Send back', done: 'Sent back to HR.' },
  unapprove: { title: 'Take the approval back', label: 'Why is the approval taken back?', ok: 'Take approval back', done: 'Approval taken back.' },
  reverse: { title: 'Reverse the payroll', label: 'Why is it reversed?', ok: 'Reverse', done: 'Payroll reversed.' },
} as const;
type Noted = keyof typeof NOTED;

/** One payroll: totals, what holds it up, its steps, and everyone's pay. */
export function PayrollRunPage() {
  const { id = '' } = useParams();
  const cat = useCategory(), w = PAY[cat], PRINTS = printsFor(cat);
  const fmt = useFormat();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { me } = useAuth();
  const [itemId, setItemId] = useState<string | null>(null);
  const [noting, setNoting] = useState<Noted | null>(null), [noteKey, setNoteKey] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // Business rule payMarking: 'run' = the whole payroll is marked paid at once, so there is nobody to pick.
  const wholeRun = me?.settings.payMarking === 'run';
  const [paidOn, setPaidOn] = useState(() => fmt.today());
  const run = useQuery({ queryKey: ['payroll', 'run', id], queryFn: () => get<PayrollRunDetail>(`${PAYROLL_RUNS}/${id}`) });
  const done = (r: PayrollRunDetail) => { qc.setQueryData(['payroll', 'run', id], r); void qc.invalidateQueries({ queryKey: ['payroll'] }); void qc.invalidateQueries({ queryKey: ['notifications'] }); };
  const again = useMutation({
    mutationFn: () => post<PayrollRunDetail>(`${PAYROLL_RUNS}/${id}/calculate`, {}),
    onSuccess: (r) => { done(r); toast('Calculated again.'); },
  });
  const step = useMutation({
    mutationFn: ({ path, body = {} }: { path: string; body?: object; said?: string }) => post<PayrollRunDetail>(`${PAYROLL_RUNS}/${id}/${path}`, body),
    onSuccess: (r, v) => { done(r); setPicked(new Set()); if (v.said) toast(v.said); },
  });
  const remove = useMutation({
    mutationFn: () => api(`${PAYROLL_RUNS}/${id}`, { method: 'DELETE' }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['payroll'] }); navigate(w.path); },
  });
  const r = run.data;
  if (!r) return <div className="report-page"><Link to={w.path} className="back-link no-print"><Icon name="ArrowLeft" size={16} />{w.title}</Link><TableState loading={run.isLoading} error={run.error} /></div>;

  const period = `${fmt.date(r.from)} to ${fmt.date(r.to)}`;
  const holding = r.problems.filter((p) => (BLOCKING as string[]).includes(p.kind));
  const notes = r.problems.filter((p) => !(BLOCKING as string[]).includes(p.kind));
  const many = new Set(r.items.map((i) => i.site)).size > 1;
  const showPaid = PAID_SHOWN.includes(r.status);
  const notReady = holding.length ? 'Put right what holds the payroll up first.' : r.outOfDate ? 'Calculate the payroll again first.' : '';
  const ask = (k: Noted) => { setNoteKey((n) => n + 1); setNoting(k); };
  const finalize = async () => {
    if (await askConfirm({ title: 'Finalize the payroll', text: `Finalize payroll ${r.number}? Its figures can then no longer change: a later correction is paid or taken in the next payroll, or the whole payroll is reversed.`, ok: 'Finalize' }))
      step.mutate({ path: 'finalize', said: 'Payroll finalized.' });
  };
  const allPaid = async () => {
    if (await askConfirm({ title: wholeRun ? 'Mark the payroll paid' : 'Mark all paid', text: `Mark every ${w.one} of payroll ${r.number} paid on ${fmt.date(paidOn)}?`, ok: wholeRun ? 'Mark paid' : 'All paid' }))
      step.mutate({ path: 'paid', body: { all: true, date: paidOn }, said: 'All marked paid.' });
  };
  const pickedPaid = r.items.filter((i) => picked.has(i.id) && i.paidOn).map((i) => i.id), pickedOpen = r.items.filter((i) => picked.has(i.id) && !i.paidOn).map((i) => i.id);
  const toggle = (itemId: string) => setPicked((s) => { const n = new Set(s); if (n.has(itemId)) n.delete(itemId); else n.add(itemId); return n; });
  const excel = () => [
    ['Employee number', 'Name', 'Designation', 'Site', 'Days paid', 'Overtime hours', 'Basic', 'Overtime', 'Allowances', 'Gross', 'Deductions', 'Advances', 'Rounding', 'Net', 'Not covered', ...(showPaid ? ['Paid on', 'Paid by'] : [])],
    ...r.items.map((i) => [i.employee.number, i.employee.name, i.designation, i.site, i.daysPaid, i.overtimeHours, i.basic, i.overtime, i.allowances, i.gross, i.deductions, i.advances, i.rounding, i.net, i.short,
      ...(showPaid ? [i.paidOn ? fmt.date(i.paidOn) : '', i.paidBy ?? ''] : [])]),
  ];

  return (
    <div className="report-page">
      <Link to={w.path} className="back-link no-print"><Icon name="ArrowLeft" size={16} />{w.title}</Link>
      <PageHeader title={`Payroll ${r.number}`} badge={<Badge tone={RUN_WORDS[r.status].tone}>{RUN_WORDS[r.status].text}</Badge>}
        subtitle={<>{placeOf(r)} · {period} · calculated by {r.calculatedBy}, {fmt.dateTime(r.calculatedAt)}</>}
        actions={<>
          <ExportButtons name={`Payroll ${r.number}`} disabled={!r.items.length} rows={excel} />
          {r.mayCalculate && <button type="button" className="btn no-print" disabled={again.isPending} onClick={() => again.mutate()}><Icon name="RefreshCw" size={16} />Calculate again</button>}
          {r.mayDelete && <button type="button" className="btn no-print" onClick={() => void confirmDelete(`Delete payroll ${r.number}? Nothing is paid by it; you can make it again.`, () => remove.mutateAsync(), 'Payroll deleted.')}><Icon name="Trash2" size={16} />Delete</button>}
          {r.may.sendBack && <button type="button" className="btn no-print" onClick={() => ask('send-back')}><Icon name="Undo2" size={16} />Send back</button>}
          {r.may.unapprove && <button type="button" className="btn no-print" onClick={() => ask('unapprove')}><Icon name="Undo2" size={16} />Take approval back</button>}
          {r.may.reverse && <button type="button" className="btn danger no-print" onClick={() => ask('reverse')}><Icon name="RotateCcw" size={16} />Reverse</button>}
          {r.may.submit && <button type="button" className="btn primary no-print" disabled={!!notReady || step.isPending} title={notReady || undefined}
            onClick={() => step.mutate({ path: 'submit', said: 'Sent for approval.' })}><Icon name="Send" size={16} />Send for approval</button>}
          {r.may.approve && <button type="button" className="btn primary no-print" disabled={!!notReady || step.isPending} title={notReady || undefined}
            onClick={() => step.mutate({ path: 'approve', said: 'Payroll approved.' })}><Icon name="Check" size={16} />Approve</button>}
          {r.may.finalize && <button type="button" className="btn primary no-print" disabled={r.outOfDate || step.isPending} title={r.outOfDate ? 'Take the approval back and calculate again first.' : undefined}
            onClick={() => void finalize()}><Icon name="Lock" size={16} />Finalize</button>}
        </>} />
      <PrintHead title={`${w.title} ${r.number}`} details={[placeOf(r), period, RUN_WORDS[r.status].text]} />
      <ErrorText error={again.error ?? remove.error ?? (noting ? null : step.error)} />
      {r.outOfDate && <div className="alert warn no-print" role="status">
        Attendance, wages or payroll rules have changed since this payroll was calculated. {r.status === 'approved' ? 'Take the approval back, then press Calculate again.' : 'Press Calculate again before it goes further.'}</div>}
      {r.needsOther && <div className="alert ok no-print" role="status">You prepared this payroll. Someone else must approve it.</div>}
      {r.status === 'reversed' && <div className="alert danger" role="status">Reversed{r.reverseReason ? `: ${r.reverseReason}` : ''}. What was paid by it is taken in the next payroll of these {w.many} for this period.</div>}

      {r.items.length > 0 && <div className="print-links no-print" role="group" aria-label="Prints">
        <span className="muted">Print:</span>
        {(Object.keys(PRINTS) as PrintKind[]).map((k) => <Link key={k} className="btn" to={`${runPath(cat, r.id)}/print/${k}`}><Icon name={PRINTS[k].icon} size={16} />{PRINTS[k].title}</Link>)}
        <Link className="btn" to={`${runPath(cat, r.id)}/compare`}><Icon name="Scale" size={16} />Compare with the old sheet</Link>
      </div>}
      <dl className="month-sums">
        <div><dt>People</dt><dd>{r.people}</dd></div>
        <div><dt>Gross</dt><dd>{fmt.money(r.gross)}</dd></div>
        <div><dt>Deductions</dt><dd>{fmt.money(r.deductions)}</dd></div>
        <div><dt>Advances taken back</dt><dd>{fmt.money(r.advances)}</dd></div>
        <div><dt>Net to pay</dt><dd>{fmt.money(r.net)}</dd></div>
      </dl>

      {holding.length > 0 && <section className="panel no-print">
        <div className="section-row"><h2>Holds the payroll up ({holding.length})</h2></div>
        <div className="alert danger" role="alert">It cannot go for approval until these are put right. Then press Calculate again.</div>
        <Problems list={holding} fmt={fmt} people={can(me!, 'attendance')} category={cat} />
      </section>}
      {notes.length > 0 && <section className="panel no-print">
        <div className="section-row"><h2>To look at ({notes.length})</h2></div>
        <Problems list={notes} fmt={fmt} people={false} category={cat} />
      </section>}

      {r.may.pay && <div className="paid-bar no-print">
        <label className="paid-date">Paid on <input type="date" value={paidOn} max={fmt.today()} min={r.from} onChange={(e) => setPaidOn(e.target.value)} /></label>
        {wholeRun ? <>
          <button type="button" className="btn" disabled={r.items.every((i) => i.paidOn) || !paidOn || step.isPending} onClick={() => void allPaid()}><Icon name="CheckCheck" size={16} />Mark the payroll paid</button>
          {r.items.some((i) => i.paidOn) && <button type="button" className="btn" disabled={step.isPending}
            onClick={() => step.mutate({ path: 'unpaid', body: { itemIds: r.items.filter((i) => i.paidOn).map((i) => i.id) }, said: 'Paid mark taken off.' })}><Icon name="X" size={16} />Take paid mark off</button>}
        </> : <>
        <button type="button" className="btn" disabled={!pickedOpen.length || !paidOn || step.isPending}
          onClick={() => step.mutate({ path: 'paid', body: { itemIds: pickedOpen, date: paidOn }, said: pickedOpen.length === 1 ? 'Marked paid.' : `${pickedOpen.length} marked paid.` })}>
          <Icon name="Check" size={16} />Mark paid{pickedOpen.length ? ` (${pickedOpen.length})` : ''}</button>
        <button type="button" className="btn" disabled={r.items.every((i) => i.paidOn) || !paidOn || step.isPending} onClick={() => void allPaid()}><Icon name="CheckCheck" size={16} />All paid</button>
        {pickedPaid.length > 0 && <button type="button" className="btn" disabled={step.isPending}
          onClick={() => step.mutate({ path: 'unpaid', body: { itemIds: pickedPaid }, said: 'Paid mark taken off.' })}><Icon name="X" size={16} />Take paid mark off ({pickedPaid.length})</button>}
        </>}
        <span className="muted">{r.items.filter((i) => i.paidOn).length} of {r.items.length} paid</span>
      </div>}

      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list pay-table">
          <thead><tr>
            <th>{r.may.pay && !wholeRun && <input type="checkbox" className="pick no-print" aria-label={`Pick every ${w.one}`} checked={!!r.items.length && picked.size === r.items.length}
              onChange={(e) => setPicked(e.target.checked ? new Set(r.items.map((i) => i.id)) : new Set())} />}Name</th>{many && <th>Site</th>}<th className="num">Days</th><th className="num">OT hours</th><th className="num">{w.basic}</th><th className="num">Overtime</th><th className="num">Allowances</th>
            <th className="num">Gross</th><th className="num">Deductions</th><th className="num">Advances</th><th className="num">Net</th>{showPaid && <th>Paid</th>}</tr></thead>
          <tbody>{r.items.map((i) => (
            <tr key={i.id}>
              <td className="card-title">{r.may.pay && !wholeRun && <input type="checkbox" className="pick no-print" aria-label={`Pick ${i.employee.name}`} checked={picked.has(i.id)} onChange={() => toggle(i.id)} />}<button type="button" className="link cell-main" onClick={() => setItemId(i.id)}>{i.employee.name}</button>
                <div className="cell-sub"><span className="code">{i.employee.number}</span> · {i.designation}{i.problems > 0 && <span className="text-danger no-print"> · {i.problems === 1 ? '1 problem' : `${i.problems} problems`}</span>}</div></td>
              {many && <td data-label="Site">{i.site}</td>}
              <td data-label="Days" className="num">{num(i.daysPaid)}</td>
              <td data-label="OT hours" className="num">{num(i.overtimeHours)}</td>
              <td data-label={w.basic} className="num nowrap">{fmt.money(i.basic)}</td>
              <td data-label="Overtime" className="num nowrap">{fmt.money(i.overtime)}</td>
              <td data-label="Allowances" className="num nowrap">{fmt.money(i.allowances)}</td>
              <td data-label="Gross" className="num nowrap">{fmt.money(i.gross)}</td>
              <td data-label="Deductions" className="num nowrap">{fmt.money(i.deductions)}</td>
              <td data-label="Advances" className="num nowrap">{fmt.money(i.advances)}</td>
              <td data-label="Net" className="num nowrap"><strong>{fmt.money(i.net)}</strong>{i.short > 0 && <div className="cell-sub text-danger">{fmt.money(i.short)} not covered</div>}</td>
              {showPaid && <td data-label="Paid" className="nowrap">{i.paidOn ? <>{fmt.date(i.paidOn)}<div className="cell-sub">{i.paidBy}</div></> : <span className="muted">Not yet</span>}</td>}
            </tr>
          ))}</tbody>
        </table>
        <TableState empty={!r.items.length} emptyText={w.empty} />
      </div>

      {r.steps.length > 0 && <section className="panel no-print">
        <div className="section-row"><h2>Steps</h2></div>
        <ul className="plain-list">{r.steps.map((s, k) => (
          <li key={k}><span className="nowrap">{fmt.dateTime(s.at)}</span>: <strong>{RUN_STEP_WORDS[s.step]}</strong> by {s.by}{s.note && <> · <span dir="auto">{s.note}</span></>}</li>
        ))}</ul>
      </section>}
      <ItemDialog runId={r.id} itemId={itemId} category={cat} onClose={() => setItemId(null)} />
      <NoteDialog key={noteKey} kind={noting} number={r.number} onClose={() => setNoting(null)}
        onSend={(note) => step.mutateAsync({ path: noting!, body: noting === 'reverse' ? { reason: note } : { note } })} />
    </div>
  );
}

/** Send back, take the approval back, or reverse: each needs a few words of why. */
function NoteDialog({ kind, number, onClose, onSend }: { kind: Noted | null; number: string; onClose: () => void; onSend: (note: string) => Promise<unknown> }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(null);
  const [shown, setShown] = useState<Noted | null>(kind);
  if (kind && kind !== shown) setShown(kind);
  const w = NOTED[shown ?? 'send-back'];
  const send = async () => {
    setBusy(true); setError(null);
    try { await onSend(note.trim()); onClose(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <FormDialog open={!!kind} onClose={onClose} onSubmit={() => void send()} busy={busy} error={error} title={w.title} subtitle={`Payroll ${number}`} submitLabel={w.ok} doneText={w.done}>
      <Field label={w.label} span="full" needed>
        <textarea rows={3} value={note} maxLength={500} dir="auto" required onChange={(e) => setNote(e.target.value)} />
      </Field>
      {shown === 'reverse' && <p className="muted" style={{ gridColumn: '1 / -1' }}>Advances and one-off amounts it used are given back. What was already paid is taken in the next payroll of these people.</p>}
    </FormDialog>
  );
}

const num = (n: number) => String(Math.round(n * 100) / 100);

function Problems({ list, fmt, people, category }: { list: RunProblem[]; fmt: ReturnType<typeof useFormat>; people: boolean; category: string }) {
  return <ul className="plain-list">{list.slice(0, 50).map((p, k) => (
    <li key={k}>{p.date && <span className="nowrap">{fmt.date(p.date)}: </span>}{p.name && <strong>{p.name}. </strong>}{p.text}
      {people && p.date && p.kind !== 'noWage' && <> <Link className="no-print" to={`/attendance/daily?date=${p.date}&category=${category}`}>Open the register</Link></>}</li>
  ))}{list.length > 50 && <li className="muted">And {list.length - 50} more.</li>}</ul>;
}

/** One person's pay: each line of the sum, then each day. */
function ItemDialog({ runId, itemId, category, onClose }: { runId: string; itemId: string | null; category: EmployeeCategory; onClose: () => void }) {
  const w = PAY[category];
  const fmt = useFormat();
  const item = useQuery({ queryKey: ['payroll', 'run', runId, 'item', itemId], queryFn: () => get<PayrollItemDetail>(`${PAYROLL_RUNS}/${runId}/items/${itemId}`), enabled: !!itemId });
  const i = itemId ? item.data : undefined;
  const sign = (k: string) => (k === 'deduction' || k === 'advance' ? '−' : '');
  return (
    <FormDialog open={!!itemId} onClose={onClose} size="xl" readOnly onSubmit={onClose} title={i ? i.employee.name : 'Pay'}
      extraButtons={i && <Link className="btn" to={`${runPath(category, runId)}/print/slips?item=${i.id}`}><Icon name="Receipt" size={16} />{w.slip}</Link>}
      subtitle={i && <><span className="code">{i.employee.number}</span> · {i.designation} · {i.site} · {fmt.date(i.run.from)} to {fmt.date(i.run.to)}</>}>
      <div style={{ gridColumn: '1 / -1' }}>
        <TableState loading={item.isLoading} error={item.error} />
        {i && <>
          {i.itemProblems.length > 0 && <div className="alert warn" role="status"><ul className="plain-list">{i.itemProblems.map((p, k) => <li key={k}>{p.date && `${fmt.date(p.date)}: `}{p.text}</li>)}</ul></div>}
          <h3>How the pay is worked out</h3>
          <div className="table-wrap"><table className="grid">
            <thead><tr><th>Line</th><th className="num">Quantity</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {i.lines.map((l, k) => <tr key={k}><td>{l.label}</td><td className="num">{l.quantity == null ? '' : num(l.quantity)}</td><td className="num nowrap">{l.rate == null ? '' : fmt.money(l.rate)}</td>
                <td className={`num nowrap${sign(l.kind) ? ' text-danger' : ''}`}>{sign(l.kind)}{fmt.money(Math.abs(l.amount))}</td></tr>)}
              <tr><th scope="row">Gross</th><td /><td /><td className="num nowrap">{fmt.money(i.gross)}</td></tr>
              <tr><th scope="row">Net to pay</th><td /><td /><td className="num nowrap"><strong>{fmt.money(i.net)}</strong></td></tr>
            </tbody>
          </table></div>
          <h3 style={{ marginTop: 18 }}>Day by day</h3>
          <div className="table-wrap table-scroll"><table className="grid">
            <thead><tr><th>Day</th><th>Site</th><th>Attendance</th><th className="num">Hours</th><th className="num">OT</th><th className="num">{w.wage}</th><th className="num">Paid part</th><th className="num">Pay</th><th className="num">OT pay</th></tr></thead>
            <tbody>{i.days.map((d) => (
              <tr key={d.date} className={d.state === 'missing' || d.state === 'draft' ? 'warn' : undefined}>
                <td className="nowrap">{fmt.date(d.date)}{(d.holiday || KIND_WORDS[d.dayKind]) && <div className="cell-sub">{d.holiday ?? KIND_WORDS[d.dayKind]}</div>}</td>
                <td>{d.site}</td>
                <td>{d.code ?? ''}{STATE_WORDS[d.state] && (d.dayKind === 'work' || d.state !== 'missing') && <div className="cell-sub">{STATE_WORDS[d.state]}</div>}{d.note && <div className="cell-sub" dir="auto">{d.note}</div>}</td>
                <td className="num">{d.hours ? num(d.hours) : ''}</td><td className="num">{d.overtime ? num(d.overtime) : ''}</td>
                <td className="num nowrap">{d.wage == null ? '' : fmt.money(d.wage)}</td><td className="num">{d.part ? num(d.part) : ''}</td>
                <td className="num nowrap">{d.pay ? fmt.money(d.pay) : ''}</td><td className="num nowrap">{d.overtimePay ? fmt.money(d.overtimePay) : ''}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </>}
      </div>
    </FormDialog>
  );
}

