import { fromCents, toCents, type PayReportKind, type PayReportLines } from '@wfp/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ReportPage } from '@/components/ReportPage';
import { useFormat } from '@/lib/format';
import { useReport } from '@/lib/reports';
import { KIND, PersonLink, useLineFilters } from './LineFilters';

const REPORT: Record<PayReportKind, { key: string; empty: string; what: string }> = {
  overtime: { key: 'overtime-pay', empty: 'No overtime was paid by finalized payroll in these dates.', what: 'Overtime' },
  deductions: { key: 'deductions', empty: 'No deductions in finalized payroll in these dates.', what: 'Deduction' },
  advances: { key: 'advance-recoveries', empty: 'No advances were taken back by finalized payroll in these dates.', what: 'Advance' },
};

/**
 * Reports → Overtime Payments, Salary Deductions and Advance Recoveries: the lines of finalized payroll whose pay period ends in the
 * dates, at the site that pays the person. A payroll number opens the payroll; a name shows only that person.
 */
export function PayLinesPage({ kind }: { kind: PayReportKind }) {
  const fmt = useFormat();
  const l = useLineFilters();
  const [typed, setTyped] = useState('');
  const r = REPORT[kind];
  const q = useReport<PayReportLines>(`payroll-lines/${kind}`, l.query, l.ok);
  const words = typed.trim().toLowerCase();
  const rows = (q.data?.rows ?? []).filter((x) => !words || [x.employee.name, x.employee.number, x.site.name, x.site.code, x.label, x.run.number].some((t) => t.toLowerCase().includes(words)));
  const amount = fromCents(rows.reduce((s, x) => s + toCents(x.amount), 0));
  const hours = Math.round(rows.reduce((s, x) => s + (x.quantity ?? 0), 0) * 100) / 100;
  const num = (n: number | null) => (n === null ? '' : String(Math.round(n * 10000) / 10000));
  // Quantity and rate only when some line has them (advances have neither).
  const qr = rows.some((x) => x.quantity !== null || x.rate !== null);

  const excel = () => [
    ['Payroll', 'Category', 'Period from', 'Period to', 'Number', 'Name', 'Project', 'Site code', 'Site', r.what, ...(kind === 'overtime' ? ['Hours', 'Rate'] : ['Quantity', 'Rate']), 'Amount'],
    ...rows.map((x) => [x.run.number, KIND[x.run.category], fmt.date(x.from), fmt.date(x.to), x.employee.number, x.employee.name, x.project?.name ?? '', x.site.code, x.site.name, x.label, x.quantity ?? '', x.rate ?? '', x.amount]),
    ['Total', '', '', '', '', '', '', '', '', '', kind === 'overtime' ? hours : '', '', amount],
  ];

  return (
    <ReportPage report={r.key} rows={excel} search={[typed, setTyped]}
      loading={l.ok && q.isLoading} error={q.error} empty={l.ok && !!q.data && !rows.length} emptyText={r.empty}
      details={l.details} filters={l.ui}
      note={<>{l.notes}<div className="alert ok" role="note"><span><strong>From finalized payroll.</strong> Payrolls whose pay period ends in these dates, at the site that pays the person.</span></div></>}>
      <dl className="month-sums">
        <div><dt>People</dt><dd>{new Set(rows.map((x) => x.employee.id)).size}</dd></div>
        <div><dt>Payrolls</dt><dd>{new Set(rows.map((x) => x.run.id)).size}</dd></div>
        {kind === 'overtime' && <div><dt>Hours</dt><dd>{hours}</dd></div>}
        <div><dt>Total</dt><dd><strong>{fmt.money(amount)}</strong></dd></div>
      </dl>
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list">
          <thead><tr><th>Person</th><th>Payroll</th><th>Site</th><th>{r.what}</th>{qr && <><th className="num">{kind === 'overtime' ? 'Hours' : 'Quantity'}</th><th className="num">Rate</th></>}<th className="num">Amount</th></tr></thead>
          <tbody>{rows.map((x, i) => <tr key={`${x.run.id} ${x.employee.id} ${i}`}>
            <td className="card-title"><PersonLink {...x.employee} onPick={l.pick} /></td>
            <td data-label="Payroll" className="nowrap"><Link to={`/payroll/${x.run.category}/${x.run.id}`}>{x.run.number}</Link><div className="cell-sub">{fmt.date(x.from)} to {fmt.date(x.to)}</div></td>
            <td data-label="Site">{x.site.name}<div className="cell-sub">{x.project?.name ?? ''}{x.project ? ' · ' : ''}{KIND[x.run.category]}</div></td>
            <td data-label={r.what}>{x.label}</td>
            {qr && <><td data-label={kind === 'overtime' ? 'Hours' : 'Quantity'} className="num card-hide-empty">{num(x.quantity)}</td>
            <td data-label="Rate" className="num nowrap card-hide-empty">{x.rate === null ? '' : fmt.money(x.rate)}</td></>}
            <td data-label="Amount" className="num nowrap"><strong>{fmt.money(x.amount)}</strong></td>
          </tr>)}</tbody>
          <tfoot><tr><th scope="row">Total</th><td /><td /><td />{qr && <><td className="num">{kind === 'overtime' ? hours : ''}</td><td /></>}<td className="num nowrap">{fmt.money(amount)}</td></tr></tfoot>
        </table>
      </div>
    </ReportPage>
  );
}
