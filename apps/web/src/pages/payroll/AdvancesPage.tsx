import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ADVANCE_HOW, ADVANCE_STATES, can, type AdvanceHow, type AdvancePage, type AdvanceRow, type AdvanceState, type PayAdjustmentRow } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { Box, PersonPicker } from '@/components/PersonPicker';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, Field, FormDialog, ListHeader, Pager, Segmented, TableState } from '@/components/ui';
import { api, get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirmDelete } from '@/lib/confirm';
import type { EmployeeRow } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { useList } from '@/lib/lists';
import { ADVANCE_WORDS, ADVANCES, PAY_ADJUSTMENTS } from '@/lib/payroll';
import { useOpenParam } from '@/lib/useOpenParam';
import { useWholeList } from '@/lib/wholeList';
import { filterSite, useWorkSite } from '@/lib/workSite';
import { OneOffForm } from './OneOffForm';

type State = AdvanceState | 'all';
const SHOW: Record<State, string> = { all: 'All advances', open: 'Being recovered', recovered: 'Paid back', cancelled: 'Cancelled' };
type Box = { kind: 'repay'; row: AdvanceRow; date: string; amount: string; note: string } | { kind: 'cancel'; row: AdvanceRow; reason: string } | { kind: 'details'; row: AdvanceRow };

/** Payroll → Advances: money given ahead of pay and what came back of it; and one-off amounts for a payroll. */
export function AdvancesPage() {
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const [work] = useWorkSite();
  const sites = me!.sites.filter((s) => can(me!, 'payroll', 'view', s.id));
  const scoped = filterSite(sites, work);
  const tab = params.get('tab') === 'one-off' ? 'one-off' : 'advances';
  const tabs = <Segmented label="Show" value={tab} onChange={(t) => setParams(t === 'advances' ? {} : { tab: t })} options={[{ value: 'advances', label: 'Advances' }, { value: 'one-off', label: 'One-off amounts' }]} />;
  return <div className="report-page">{tab === 'one-off' ? <OneOffList tabs={tabs} sites={sites} scoped={scoped} /> : <Advances tabs={tabs} sites={sites} scoped={scoped} />}</div>;
}

function Advances({ tabs, sites, scoped }: { tabs: React.ReactNode; sites: { id: string; name: string }[]; scoped: string }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const { me } = useAuth();
  const [params] = useSearchParams();
  const [state, setState] = useState<State>(() => (['all', ...ADVANCE_STATES] as string[]).includes(params.get('state') ?? '') ? params.get('state') as State : 'open');
  const [typed, setTyped] = useState(params.get('q') ?? ''), [q, setQ] = useState(typed);
  const [siteId, setSiteId] = useState('');
  const [page, setPage] = useState(1);
  const [giving, setGiving] = useState(false);
  const [form, setForm] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);
  useEffect(() => setPage(1), [q, state, siteId, scoped]);

  const key = new URLSearchParams({ state, q, siteId: scoped || siteId }).toString();
  const load = (p: number, size = '') => get<AdvancePage>(`${ADVANCES}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['payroll', 'advances', key, page], queryFn: () => load(page), placeholderData: keepPreviousData });
  const { all, rows, pages, loadAll } = useWholeList<AdvanceRow>(key, data, load);
  useOpenParam(data.data?.rows, (r) => setBox({ kind: 'details', row: r }));
  const d = data.data;
  const reload = () => void qc.invalidateQueries({ queryKey: ['payroll'] });
  const act = useMutation({
    mutationFn: (b: Box) => (b.kind === 'repay' ? post<AdvanceRow>(`${ADVANCES}/${b.row.id}/repay`, { date: b.date, amount: Number(b.amount), note: b.note || null })
      : post<AdvanceRow>(`${ADVANCES}/${b.row.id}/cancel`, { reason: (b as { reason: string }).reason })),
    onSuccess: () => { setBox(null); reload(); },
  });
  const unrepay = useMutation({ mutationFn: (x: { row: AdvanceRow; id: string }) => api<AdvanceRow>(`${ADVANCES}/${x.row.id}/repayments/${x.id}`, { method: 'DELETE' }), onSuccess: (r) => { setBox({ kind: 'details', row: r }); reload(); } });

  const mayGive = me!.sites.some((s) => can(me!, 'payroll', 'edit', s.id));
  const buttons = rows.some((r) => r.mayRepay || r.mayCancel), many = sites.length > 1;
  const siteName = sites.find((s) => s.id === (scoped || siteId))?.name;
  const plan = (r: AdvanceRow) => (r.how === 'amount' ? `${fmt.money(r.perPayroll!)} each payroll` : r.how === 'parts' ? `In ${r.parts} parts` : 'All at the next payroll');
  const excel = () => [
    ['Number', 'Employee number', 'Name', 'Labor or staff', 'Site', 'Given on', 'Amount', 'Recovery', 'From', 'Recovered', 'Left', 'Next payroll takes', 'Status', 'Paid by', 'Reason', 'Given by'],
    ...rows.map((r) => [r.number, r.employee.number, r.employee.name, r.employee.category === 'labor' ? 'Labor' : 'Staff', r.site.name, fmt.date(r.givenOn), r.amount, plan(r), fmt.date(r.startsOn),
      r.recovered, r.left, r.next, ADVANCE_WORDS[r.state].text, r.paymentMethod?.name ?? '', r.reason, r.givenBy]),
  ];

  return (
    <>
      <ListHeader title="Advances" subtitle="Money given ahead of pay. Payroll takes it back as planned, never more than the payroll rules allow." search={typed} onSearch={setTyped}
        onAdd={mayGive ? () => { setForm((n) => n + 1); setGiving(true); } : undefined} addLabel="Give an advance" tools={<ExportButtons name="Advances" disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<>
          {tabs}
          <select aria-label="Status" value={state} onChange={(e) => setState(e.target.value as State)}>{(['all', ...ADVANCE_STATES] as const).map((s) => <option key={s} value={s}>{SHOW[s]}</option>)}</select>
          {!scoped && many && <select aria-label="Site" value={siteId} onChange={(e) => setSiteId(e.target.value)}><option value="">All sites</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        </>} />
      <PrintHead title="Advances" details={[SHOW[state], siteName, q && `Filter: ${q}`, !all && pages > 1 && `page ${page} of ${pages}`]} />
      {d && d.total > 0 && <dl className="month-sums"><div><dt>Given</dt><dd>{fmt.money(d.totals.amount)}</dd></div><div><dt>Came back</dt><dd>{fmt.money(d.totals.recovered)}</dd></div><div><dt>Still owing</dt><dd>{fmt.money(d.totals.left)}</dd></div></dl>}
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list">
          <thead><tr><th>Name</th><th>Advance</th>{many && <th>Site</th>}<th className="num">Amount</th><th>Recovery</th><th className="num">Left</th><th>Status</th>{buttons && <th className="no-print" aria-label="Buttons" />}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td className="card-title"><span className="cell-main">{r.employee.name}</span><div className="cell-sub"><span className="code">{r.employee.number}</span></div></td>
              <td data-label="Advance"><button type="button" className="link" onClick={() => setBox({ kind: 'details', row: r })}><span className="code">{r.number}</span></button><div className="cell-sub">{fmt.date(r.givenOn)}</div></td>
              {many && <td data-label="Site">{r.site.name}</td>}
              <td data-label="Amount" className="num nowrap">{fmt.money(r.amount)}</td>
              <td data-label="Recovery">{plan(r)}{r.startsOn > r.givenOn && <div className="cell-sub">from {fmt.date(r.startsOn)}</div>}</td>
              <td data-label="Left" className="num nowrap"><strong>{fmt.money(r.left)}</strong>{r.next > 0 && <div className="cell-sub">next {fmt.money(r.next)}</div>}</td>
              <td data-label="Status"><Badge tone={ADVANCE_WORDS[r.state].tone}>{ADVANCE_WORDS[r.state].text}</Badge>{r.cancelReason && <div className="cell-sub" dir="auto">{r.cancelReason}</div>}</td>
              {buttons && <td className="no-print"><div className="row-buttons">
                {r.mayRepay && <button type="button" className="btn small" onClick={() => { act.reset(); setBox({ kind: 'repay', row: r, date: fmt.today(), amount: String(r.left), note: '' }); }}>Paid back</button>}
                {r.mayCancel && <button type="button" className="btn small" onClick={() => { act.reset(); setBox({ kind: 'cancel', row: r, reason: '' }); }}>Cancel</button>}
              </div></td>}
            </tr>
          ))}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!d && !d.rows.length} emptyText={q || siteId || state !== 'all' ? 'No advance matches.' : 'No advances yet. Press Give an advance to add one.'} />
      </div>
      {d && d.total > 0 && <Pager total={d.total} one="advance" many="advances" page={page} pages={all ? 1 : pages} onPage={setPage} />}

      <AdvanceForm key={form} open={giving} onClose={() => setGiving(false)} />
      <FormDialog open={!!box && box.kind !== 'details'} onClose={() => setBox(null)} busy={act.isPending} error={act.error}
        title={box?.kind === 'cancel' ? 'Cancel the advance' : 'Paid back in cash'} subtitle={box && `${box.row.number}, ${box.row.employee.name}. Left: ${fmt.money(box.row.left)}.`}
        submitLabel={box?.kind === 'cancel' ? 'Cancel advance' : 'Save'} cancelLabel="Back" doneText={box?.kind === 'cancel' ? 'Cancelled.' : 'Saved. Payroll takes only what is left.'}
        onSubmit={() => box && act.mutate(box)}>
        {box?.kind === 'repay' && <>
          <Field label="Day" needed><input type="date" value={box.date} min={box.row.givenOn} onChange={(x) => setBox({ ...box, date: x.target.value })} /></Field>
          <Field label="Amount" needed><input type="number" min="0" step="0.01" value={box.amount} onChange={(x) => setBox({ ...box, amount: x.target.value })} /></Field>
          <Field label="Note" span="full"><input dir="auto" value={box.note} maxLength={250} onChange={(x) => setBox({ ...box, note: x.target.value })} /></Field>
        </>}
        {box?.kind === 'cancel' && <Field label="Reason" needed span="full"><input dir="auto" value={box.reason} maxLength={250} onChange={(x) => setBox({ ...box, reason: x.target.value })} /></Field>}
      </FormDialog>
      <FormDialog open={box?.kind === 'details'} onClose={() => setBox(null)} title={box ? `Advance ${box.row.number}` : ''} subtitle={box && `${box.row.employee.name}, given on ${fmt.date(box.row.givenOn)} by ${box.row.givenBy}`}
        readOnly onSubmit={() => setBox(null)}>
        {box?.kind === 'details' && <div style={{ gridColumn: '1 / -1' }}>
          <p dir="auto">{box.row.reason}</p>
          <p>{fmt.money(box.row.amount)}{box.row.paymentMethod && `, paid by ${box.row.paymentMethod.name.toLowerCase()}`}. {plan(box.row)}. Came back: {fmt.money(box.row.recovered)}; left {fmt.money(box.row.left)}.</p>
          <ErrorText error={unrepay.error} />
          {box.row.recoveries.length ? <div className="table-wrap"><table className="grid">
            <thead><tr><th>Day</th><th>How</th><th className="num">Amount</th><th>Note</th><th aria-label="Remove" /></tr></thead>
            <tbody>{box.row.recoveries.map((r) => (
              <tr key={r.id}><td>{fmt.date(r.date)}</td><td>{r.kind === 'cash' ? `Paid back, ${r.madeBy}` : 'Payroll'}</td><td className="num">{fmt.money(r.amount)}</td><td dir="auto">{r.note}</td>
                <td>{r.kind === 'cash' && box.row.state !== 'cancelled' && <button type="button" className="icon-btn" aria-label={`Take back the repayment of ${fmt.date(r.date)}`}
                  onClick={() => void confirmDelete('Take back this repayment? Do this only when it was entered by mistake.', () => unrepay.mutateAsync({ row: box.row, id: r.id }))}><Icon name="Trash2" size={16} /></button>}</td></tr>
            ))}</tbody>
          </table></div> : <p className="muted">Nothing came back yet.</p>}
          {can(me!, 'employees') && <p><Link to={`/employees/person/${box.row.employee.id}`}>Open {box.row.employee.name}</Link></p>}
        </div>}
      </FormDialog>
    </>
  );
}

/** Giving an advance to one person. */
function AdvanceForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const { me } = useAuth();
  const methods = useList('payment_method');
  const [person, setPerson] = useState<EmployeeRow | null>(null);
  const [f, setF] = useState({ givenOn: fmt.today(), amount: '', how: 'amount' as AdvanceHow, perPayroll: '', parts: '3', startsOn: '', reason: '', paymentMethodId: '' });
  const [wrong, setWrong] = useState('');
  const allowed = me!.sites.filter((s) => can(me!, 'payroll', 'edit', s.id)).map((s) => s.id);
  const send = useMutation({
    mutationFn: () => post<AdvanceRow>(ADVANCES, {
      employeeId: person!.id, givenOn: f.givenOn, amount: Number(f.amount), how: f.how, perPayroll: f.how === 'amount' ? Number(f.perPayroll) : null,
      parts: f.how === 'parts' ? Number(f.parts) : null, startsOn: f.startsOn || null, reason: f.reason, paymentMethodId: f.paymentMethodId || null,
    }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['payroll'] }); onClose(); },
  });
  const submit = () => {
    const bad = !person ? 'Pick the person.' : !(Number(f.amount) > 0) ? 'Enter the amount.' : f.how === 'amount' && !(Number(f.perPayroll) > 0) ? 'Enter what each payroll takes.' : !f.reason.trim() ? 'Write the reason.' : '';
    setWrong(bad);
    if (!bad) send.mutate();
  };
  const set = (k: keyof typeof f) => (x: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setWrong(''); setF({ ...f, [k]: x.target.value }); };
  return (
    <FormDialog open={open} onClose={onClose} title="Give an advance" submitLabel="Give advance" doneText="Saved. Payroll takes it back as planned." busy={send.isPending} error={wrong ? new Error(wrong) : send.error} onSubmit={submit}>
      <PersonPicker person={person} onPick={(e) => { setPerson(e); setWrong(''); }} allowed={allowed} needed />
      <Field label="Given on" needed><input type="date" value={f.givenOn} onChange={set('givenOn')} /></Field>
      <Field label="Amount" needed><input type="number" min="0" step="0.01" value={f.amount} onChange={set('amount')} /></Field>
      <Field label="Paid by"><select value={f.paymentMethodId} onChange={set('paymentMethodId')}><option value="">Not said</option>{(methods.data ?? []).filter((m) => m.isActive).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
      <Box label="Taken back" full><Segmented label="Taken back" value={f.how} onChange={(how) => setF({ ...f, how })} options={(Object.keys(ADVANCE_HOW) as AdvanceHow[]).map((k) => ({ value: k, label: ADVANCE_HOW[k] }))} /></Box>
      {f.how === 'amount' && <Field label="Each payroll" needed><input type="number" min="0" step="0.01" value={f.perPayroll} onChange={set('perPayroll')} /></Field>}
      {f.how === 'parts' && <Field label="Parts" needed hint={Number(f.amount) > 0 && Number(f.parts) > 0 ? `About ${fmt.money(Math.floor(Number(f.amount) * 100 / Number(f.parts)) / 100)} each payroll.` : undefined}><input type="number" min="1" max="60" step="1" value={f.parts} onChange={set('parts')} /></Field>}
      <Field label="Start taking it back from" hint="Empty: from the payroll of the day it was given."><input type="date" value={f.startsOn} min={f.givenOn} onChange={set('startsOn')} /></Field>
      <Field label="Reason" span="full" needed><input dir="auto" value={f.reason} maxLength={250} onChange={set('reason')} /></Field>
      <p className="muted" style={{ gridColumn: '1 / -1' }}>A payroll never takes more than the payroll rules allow; what it cannot take stays owing.</p>
    </FormDialog>
  );
}

function OneOffList({ tabs, sites, scoped }: { tabs: React.ReactNode; sites: { id: string; name: string }[]; scoped: string }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const { me } = useAuth();
  const [open, setOpen] = useState(true);
  const [siteId, setSiteId] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(0);
  const [search, setSearch] = useState('');
  const key = new URLSearchParams({ siteId: scoped || siteId, ...(open ? { open: 'true' } : {}) }).toString();
  const data = useQuery({ queryKey: ['payroll', 'one-off', key], queryFn: () => get<PayAdjustmentRow[]>(`${PAY_ADJUSTMENTS}?${key}`) });
  const remove = useMutation({ mutationFn: (id: string) => api(`${PAY_ADJUSTMENTS}/${id}`, { method: 'DELETE' }), onSuccess: () => void qc.invalidateQueries({ queryKey: ['payroll'] }) });
  const words = search.trim().toLowerCase();
  const rows = (data.data ?? []).filter((r) => !words || `${r.employee.name} ${r.employee.number} ${r.reason}`.toLowerCase().includes(words));
  const mayAdd = me!.sites.some((s) => can(me!, 'payroll', 'edit', s.id));
  const excel = () => [
    ['Employee number', 'Name', 'For the payroll of', 'Kind', 'Item', 'Amount', 'Reason', 'Taken by a payroll', 'Entered by'],
    ...rows.map((r) => [r.employee.number, r.employee.name, fmt.date(r.forDate), r.kind === 'earning' ? 'Paid' : 'Taken', r.item?.name ?? '', r.amount, r.reason, r.used ? 'Yes' : '', r.madeBy]),
  ];
  return (
    <>
      <ListHeader title="Advances" subtitle="One-off amounts: paid or taken once, in the payroll of the day given." search={search} onSearch={setSearch} onAdd={mayAdd ? () => { setForm((n) => n + 1); setAdding(true); } : undefined} addLabel="Add a one-off amount"
        tools={<ExportButtons name="One-off amounts" disabled={!rows.length} rows={excel} />}
        filters={<>
          {tabs}
          <select aria-label="Which" value={open ? 'open' : 'all'} onChange={(e) => setOpen(e.target.value === 'open')}><option value="open">Not in a payroll yet</option><option value="all">All</option></select>
          {!scoped && sites.length > 1 && <select aria-label="Site" value={siteId} onChange={(e) => setSiteId(e.target.value)}><option value="">All sites</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        </>} />
      <PrintHead title="One-off amounts" details={[open ? 'Not in a payroll yet' : 'All', sites.find((s) => s.id === (scoped || siteId))?.name, words && `Filter: ${search.trim()}`]} />
      <ErrorText error={remove.error} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list">
          <thead><tr><th>Name</th><th>For the payroll of</th><th className="num">Amount</th><th>Reason</th><th>Entered by</th><th className="no-print" aria-label="Remove" /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td className="card-title"><span className="cell-main">{r.employee.name}</span><div className="cell-sub"><span className="code">{r.employee.number}</span></div></td>
              <td data-label="For the payroll of" className="nowrap">{fmt.date(r.forDate)}{r.used && <div className="cell-sub">In a payroll</div>}</td>
              <td data-label="Amount" className="num nowrap"><span className={r.kind === 'deduction' ? 'text-danger' : undefined}>{r.kind === 'deduction' ? '−' : '+'}{fmt.money(r.amount)}</span>{r.item && <div className="cell-sub">{r.item.name}</div>}</td>
              <td data-label="Reason" dir="auto">{r.reason}{r.source === 'correction' && <div className="cell-sub">From a correction</div>}</td>
              <td data-label="Entered by">{r.madeBy}<div className="cell-sub">{fmt.dayOf(r.createdAt)}</div></td>
              <td className="no-print">{r.mayRemove && <button type="button" className="icon-btn" aria-label={`Remove the amount for ${r.employee.name}`}
                onClick={() => void confirmDelete(`Remove this amount for ${r.employee.name}?`, () => remove.mutateAsync(r.id))}><Icon name="Trash2" size={16} /></button>}</td>
            </tr>
          ))}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!data.data && !rows.length} emptyText={words ? 'No amount matches.' : open ? 'Nothing waits for a payroll.' : 'No one-off amounts yet.'} />
      </div>
      <OneOffForm key={form} open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
