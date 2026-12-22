import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BLOCKING, can, RUN_WORDS, type PayrollItemDetail, type PayrollRunDetail, type RunProblem } from '@wfp/shared';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, FormDialog, PageHeader, TableState } from '@/components/ui';
import { api, get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirmDelete } from '@/lib/confirm';
import { useFormat } from '@/lib/format';
import { PAYROLL_RUNS } from '@/lib/payroll';
import { toast } from '@/lib/toast';
import { placeOf } from './LaborPayrollPage';

const STATE_WORDS: Record<string, string> = { submitted: '', draft: 'Draft, not submitted', left: 'Draft, left out', missing: 'Nothing entered', none: '' };
const KIND_WORDS: Record<string, string> = { weekly: 'Weekly holiday', public: 'Public holiday', work: '' };

/** One payroll: totals, what holds it up, and every worker's pay. */
export function PayrollRunPage() {
  const { id = '' } = useParams();
  const fmt = useFormat();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { me } = useAuth();
  const [itemId, setItemId] = useState<string | null>(null);
  const run = useQuery({ queryKey: ['payroll', 'run', id], queryFn: () => get<PayrollRunDetail>(`${PAYROLL_RUNS}/${id}`) });
  const again = useMutation({
    mutationFn: () => post<PayrollRunDetail>(`${PAYROLL_RUNS}/${id}/calculate`, {}),
    onSuccess: (r) => { qc.setQueryData(['payroll', 'run', id], r); void qc.invalidateQueries({ queryKey: ['payroll'] }); toast('Calculated again.'); },
  });
  const remove = useMutation({
    mutationFn: () => api(`${PAYROLL_RUNS}/${id}`, { method: 'DELETE' }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['payroll'] }); navigate('/payroll/labor'); },
  });
  const r = run.data;
  if (!r) return <div className="report-page"><Link to="/payroll/labor" className="back-link no-print"><Icon name="ArrowLeft" size={16} />Labor Payroll</Link><TableState loading={run.isLoading} error={run.error} /></div>;

  const period = `${fmt.date(r.from)} to ${fmt.date(r.to)}`;
  const holding = r.problems.filter((p) => (BLOCKING as string[]).includes(p.kind));
  const notes = r.problems.filter((p) => !(BLOCKING as string[]).includes(p.kind));
  const many = new Set(r.items.map((i) => i.site)).size > 1;
  const excel = () => [
    ['Employee number', 'Name', 'Designation', 'Site', 'Days paid', 'Overtime hours', 'Basic', 'Overtime', 'Allowances', 'Gross', 'Deductions', 'Advances', 'Rounding', 'Net', 'Not covered'],
    ...r.items.map((i) => [i.employee.number, i.employee.name, i.designation, i.site, i.daysPaid, i.overtimeHours, i.basic, i.overtime, i.allowances, i.gross, i.deductions, i.advances, i.rounding, i.net, i.short]),
  ];

  return (
    <div className="report-page">
      <Link to="/payroll/labor" className="back-link no-print"><Icon name="ArrowLeft" size={16} />Labor Payroll</Link>
      <PageHeader title={`Payroll ${r.number}`} badge={<Badge tone={RUN_WORDS[r.status].tone}>{RUN_WORDS[r.status].text}</Badge>}
        subtitle={<>{placeOf(r)} · {period} · calculated by {r.calculatedBy}, {fmt.dateTime(r.calculatedAt)}</>}
        actions={<>
          <ExportButtons name={`Payroll ${r.number}`} disabled={!r.items.length} rows={excel} />
          {r.mayCalculate && <button type="button" className="btn no-print" disabled={again.isPending} onClick={() => again.mutate()}><Icon name="RefreshCw" size={16} />Calculate again</button>}
          {r.mayDelete && <button type="button" className="btn no-print" onClick={() => void confirmDelete(`Delete payroll ${r.number}? Nothing is paid by it; you can make it again.`, () => remove.mutateAsync(), 'Payroll deleted.')}><Icon name="Trash2" size={16} />Delete</button>}
        </>} />
      <PrintHead title={`Labor payroll ${r.number}`} details={[placeOf(r), period, RUN_WORDS[r.status].text]} />
      <ErrorText error={again.error ?? remove.error} />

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
        <Problems list={holding} fmt={fmt} people={can(me!, 'attendance')} />
      </section>}
      {notes.length > 0 && <section className="panel no-print">
        <div className="section-row"><h2>To look at ({notes.length})</h2></div>
        <Problems list={notes} fmt={fmt} people={false} />
      </section>}

      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list">
          <thead><tr><th>Name</th>{many && <th>Site</th>}<th className="num">Days</th><th className="num">OT hours</th><th className="num">Basic</th><th className="num">Overtime</th><th className="num">Allowances</th>
            <th className="num">Gross</th><th className="num">Deductions</th><th className="num">Advances</th><th className="num">Net</th></tr></thead>
          <tbody>{r.items.map((i) => (
            <tr key={i.id}>
              <td className="card-title"><button type="button" className="link cell-main" onClick={() => setItemId(i.id)}>{i.employee.name}</button>
                <div className="cell-sub"><span className="code">{i.employee.number}</span> · {i.designation}{i.problems > 0 && <span className="text-danger no-print"> · {i.problems === 1 ? '1 problem' : `${i.problems} problems`}</span>}</div></td>
              {many && <td data-label="Site">{i.site}</td>}
              <td data-label="Days" className="num">{num(i.daysPaid)}</td>
              <td data-label="OT hours" className="num">{num(i.overtimeHours)}</td>
              <td data-label="Basic" className="num nowrap">{fmt.money(i.basic)}</td>
              <td data-label="Overtime" className="num nowrap">{fmt.money(i.overtime)}</td>
              <td data-label="Allowances" className="num nowrap">{fmt.money(i.allowances)}</td>
              <td data-label="Gross" className="num nowrap">{fmt.money(i.gross)}</td>
              <td data-label="Deductions" className="num nowrap">{fmt.money(i.deductions)}</td>
              <td data-label="Advances" className="num nowrap">{fmt.money(i.advances)}</td>
              <td data-label="Net" className="num nowrap"><strong>{fmt.money(i.net)}</strong>{i.short > 0 && <div className="cell-sub text-danger">{fmt.money(i.short)} not covered</div>}</td>
            </tr>
          ))}</tbody>
        </table>
        <TableState empty={!r.items.length} emptyText="Nobody is paid in this payroll. Check that the workers have a wage and attendance for the period." />
      </div>
      <ItemDialog runId={r.id} itemId={itemId} onClose={() => setItemId(null)} />
    </div>
  );
}

const num = (n: number) => String(Math.round(n * 100) / 100);

function Problems({ list, fmt, people }: { list: RunProblem[]; fmt: ReturnType<typeof useFormat>; people: boolean }) {
  return <ul className="plain-list">{list.slice(0, 50).map((p, k) => (
    <li key={k}>{p.date && <span className="nowrap">{fmt.date(p.date)}: </span>}{p.name && <strong>{p.name}. </strong>}{p.text}
      {people && p.date && p.kind !== 'noWage' && <> <Link className="no-print" to={`/attendance/daily?date=${p.date}&category=labor`}>Open the register</Link></>}</li>
  ))}{list.length > 50 && <li className="muted">And {list.length - 50} more.</li>}</ul>;
}

/** One worker's pay: each line of the sum, then each day. */
function ItemDialog({ runId, itemId, onClose }: { runId: string; itemId: string | null; onClose: () => void }) {
  const fmt = useFormat();
  const item = useQuery({ queryKey: ['payroll', 'run', runId, 'item', itemId], queryFn: () => get<PayrollItemDetail>(`${PAYROLL_RUNS}/${runId}/items/${itemId}`), enabled: !!itemId });
  const i = itemId ? item.data : undefined;
  const sign = (k: string) => (k === 'deduction' || k === 'advance' ? '−' : '');
  return (
    <FormDialog open={!!itemId} onClose={onClose} size="xl" readOnly onSubmit={onClose} title={i ? i.employee.name : 'Pay'}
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
            <thead><tr><th>Day</th><th>Site</th><th>Attendance</th><th className="num">Hours</th><th className="num">OT</th><th className="num">Wage</th><th className="num">Paid part</th><th className="num">Pay</th><th className="num">OT pay</th></tr></thead>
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

