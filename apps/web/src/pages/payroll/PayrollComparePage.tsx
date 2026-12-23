import { useMutation, useQuery } from '@tanstack/react-query';
import { COMPARE_LABELS, comparePay, fromCents, readOldPaySheet, toCents, type CompareRow, type CompareState, type NewPay, type OldSheet, type PayrollPrint } from '@wfp/shared';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, FormSection, ListHeader, Segmented, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { useFormat } from '@/lib/format';
import { PAYROLL_RUNS } from '@/lib/payroll';
import { PAY, runPath, useCategory } from '@/lib/payroll-words';
import { readXlsx } from '@/lib/xlsx-read';
import { placeOf } from './PayrollListPage';

type Show = 'all' | 'different' | 'same' | 'missing';
const STATE: Record<CompareState, { text: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' }> = {
  same: { text: 'Same', tone: 'ok' }, different: { text: 'Different', tone: 'danger' }, onlyNew: { text: 'Not on the old sheet', tone: 'warn' }, onlyOld: { text: 'Not in this payroll', tone: 'warn' },
};
const BY: Record<NonNullable<CompareRow['by']>, string> = { number: 'by number', cnic: 'by CNIC', name: 'by name' };

/**
 * Payroll → a payroll → Compare with the old sheet: before go-live, the same period is paid the old way and here. HR picks the old sheet
 * (Excel), and each person's old net pay is set beside this payroll's, with the reason for a difference. Nothing is saved.
 */
export function PayrollComparePage() {
  const { id = '' } = useParams();
  const cat = useCategory(), w = PAY[cat];
  const fmt = useFormat();
  const q = useQuery({ queryKey: ['payroll', 'run', id, 'print'], queryFn: () => get<PayrollPrint>(`${PAYROLL_RUNS}/${id}/print`) });
  const [sheet, setSheet] = useState<(OldSheet & { file: string }) | null>(null);
  const [upTo, setUpTo] = useState('1');
  const [show, setShow] = useState<Show>('all');
  const [typed, setTyped] = useState('');
  const read = useMutation({
    mutationFn: async (file: File) => { const x = await readXlsx(file); return { file: file.name, ...readOldPaySheet(x.cells) }; },
    onMutate: () => setSheet(null),
    onSuccess: (s) => { setSheet(s); setShow('all'); },
  });

  const p = q.data;
  const now: NewPay[] = useMemo(() => (p?.items ?? []).filter((i) => i.active || p!.run.status === 'reversed').map((i) => ({
    id: i.id, employeeId: i.employee.id, number: i.employee.number, cnic: i.cnic, name: i.employee.name,
    days: i.daysPaid, overtimeHours: i.overtimeHours, gross: toCents(i.gross), deductions: toCents(i.deductions), advances: toCents(i.advances), net: toCents(i.net),
  })), [p]);
  const sameUpTo = Math.max(0, toCents(Number(upTo) || 0));
  const result = useMemo(() => (sheet ? comparePay(now, sheet.rows, sameUpTo) : null), [now, sheet, sameUpTo]);

  const back = <Link to={runPath(cat, id)} className="back-link no-print"><Icon name="ArrowLeft" size={16} />{p ? `${w.title} ${p.run.number}` : 'Payroll'}</Link>;
  if (!p) return <div className="report-page">{back}<TableState loading={q.isLoading} error={q.error} /></div>;

  const period = `${fmt.date(p.run.from)} to ${fmt.date(p.run.to)}`;
  const words = typed.trim().toLowerCase();
  const rows = (result?.rows ?? []).filter((r) => (show === 'all' || (show === 'missing' ? r.state === 'onlyNew' || r.state === 'onlyOld' : r.state === show))
    && (!words || [r.now?.name, r.now?.number, r.old?.name, r.old?.number, r.old?.cnic].some((t) => t?.toLowerCase().includes(words))));
  const t = result?.totals;
  const cents = (c: number | null | undefined) => (c === null || c === undefined ? '' : fmt.money(fromCents(c)));
  const who = (r: CompareRow) => r.now ?? { name: r.old!.name ?? r.old!.cnic ?? r.old!.number ?? '?', number: r.old!.number ?? '' };
  const excel = () => [
    ['Employee number', 'Name', 'Result', 'Matched', 'Old sheet row', 'Old net', 'New net', 'Difference', 'Days paid (old)', 'Days paid (new)', 'Overtime hours (old)', 'Overtime hours (new)', 'Deductions (old)', 'Deductions (new)', 'Why'],
    ...rows.map((r) => [who(r).number, who(r).name, STATE[r.state].text, r.by ? BY[r.by] : '', r.old?.row ?? '', r.old ? fromCents(r.old.net) : '', r.now ? fromCents(r.now.net) : '', r.difference === null ? '' : fromCents(r.difference),
      r.old?.days ?? '', r.now?.days ?? '', r.old?.overtimeHours ?? '', r.now?.overtimeHours ?? '', r.old?.deductions === undefined ? '' : fromCents(r.old.deductions), r.now ? fromCents(r.now.deductions) : '', r.why.join('; ')]),
  ];

  return (
    <div className="report-page">
      {back}
      <ListHeader title="Compare with the old sheet" subtitle={`${w.title} ${p.run.number}, ${period}. Pick the sheet paid the old way for the same ${w.many} and period. Nothing is saved.`}
        search={typed} onSearch={setTyped}
        tools={<ExportButtons name={`Compare ${p.run.number}`} disabled={!rows.length} rows={excel} />}
        filters={result && <>
          <Segmented<Show> label="Show" value={show} onChange={setShow} options={[
            { value: 'all', label: `All ${result.rows.length}` }, { value: 'different', label: `Different ${t!.different}` }, { value: 'same', label: `Same ${t!.same}` }, { value: 'missing', label: `On one side ${t!.onlyNew + t!.onlyOld}` },
          ]} />
          <label className="from-to">Same up to<input type="number" min="0" step="1" value={upTo} onChange={(e) => setUpTo(e.target.value)} aria-label="Count as the same up to" style={{ width: '6em' }} /></label>
        </>} />
      <PrintHead title={`Compare ${p.run.number} with the old sheet`} details={[placeOf(p.run), period, sheet?.file, show !== 'all' && `Showing: ${show === 'missing' ? 'on one side only' : show}`]} />

      <FormSection title="The old sheet" description="An Excel sheet (.xlsx) with a row of headings: the employee number, CNIC or name, and the net pay. Days, overtime hours, gross, deductions and advances, when there, explain the differences.">
        <div className="file-drop no-print">
          <label className={`btn${sheet ? '' : ' primary'}`}><Icon name="Paperclip" size={16} />{sheet ? 'Pick another file' : 'Pick the old sheet'}
            <input type="file" hidden aria-label="Pick the old sheet" disabled={read.isPending} accept=".xlsx" onChange={(e) => { const f = e.target.files?.[0]; if (f) read.mutate(f); e.target.value = ''; }} />
          </label>
          {sheet && <span>{sheet.file}: headings in row {sheet.headingRow}, read: {sheet.columns.map((c) => COMPARE_LABELS[c]).join(', ')}.</span>}
        </div>
        {sheet && sheet.skipped.length > 0 && <p className="muted small">Rows without a net pay, left out: {sheet.skipped.join(', ')}.</p>}
      </FormSection>
      <ErrorText error={read.error} />
      {read.isPending && <p className="muted" role="status">Reading…</p>}

      {result && <>
        <dl className="month-sums">
          <div><dt>Old sheet</dt><dd>{cents(t!.old)}</dd></div>
          <div><dt>This payroll</dt><dd>{cents(t!.now)}</dd></div>
          <div><dt>Difference</dt><dd>{cents(t!.difference)}</dd></div>
          <div><dt>Same</dt><dd>{t!.same}</dd></div>
          <div><dt>Different</dt><dd>{t!.different}</dd></div>
        </dl>
        {t!.different === 0 && t!.onlyNew === 0 && t!.onlyOld === 0
          ? <div className="alert ok" role="status"><span>Every person is paid the same as on the old sheet.</span></div>
          : <div className="alert warn" role="status"><span>Explain every difference before paying: correct the attendance or the rules and calculate again, or note why the old sheet was wrong.</span></div>}
        <div className="table-wrap table-scroll">
          {rows.length > 0 && <table className="grid phone-cards phone-list">
            <thead><tr><th>Name</th><th>Result</th><th className="num">Old net</th><th className="num">New net</th><th className="num">Difference</th><th>Why</th></tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={r.now?.id ?? `old-${r.old!.row}-${i}`}>
                <td className="card-title"><span className="cell-main">{who(r).name}</span>
                  <div className="cell-sub">{who(r).number && <span className="code">{who(r).number}</span>}{r.old && <> · old row {r.old.row}</>}{r.by && r.by !== 'number' && <> · {BY[r.by]}</>}</div></td>
                <td data-label="Result"><Badge tone={STATE[r.state].tone}>{STATE[r.state].text}</Badge></td>
                <td data-label="Old net" className="num">{cents(r.old?.net)}</td>
                <td data-label="New net" className="num">{cents(r.now?.net)}</td>
                <td data-label="Difference" className="num">{r.difference ? cents(r.difference) : ''}</td>
                <td data-label="Why">{r.why.join('; ')}</td>
              </tr>
            ))}</tbody>
          </table>}
          <TableState loading={false} error={null} empty={!rows.length} emptyText="Nobody matches." />
        </div>
        <p className="muted small">Difference is this payroll less the old sheet. People are matched by employee number, then CNIC, then name (only when the name is on each side once).</p>
      </>}
    </div>
  );
}
