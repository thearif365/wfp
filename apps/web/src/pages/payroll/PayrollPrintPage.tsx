import { useQuery } from '@tanstack/react-query';
import { RUN_WORDS, type EmployeeCategory, type PayrollPrint, type PayrollPrintItem } from '@wfp/shared';
import { useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { BrandMark } from '@/components/BrandMark';
import { Icon } from '@/components/Icon';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, PageHeader, Segmented, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormat } from '@/lib/format';
import { PAYROLL_RUNS } from '@/lib/payroll';
import { PAY, people, runPath, useCategory } from '@/lib/payroll-words';
import { LINE_UR, slipWords } from '@/lib/slip-words';
import { placeOf } from './PayrollListPage';

export type PrintKind = 'register' | 'slips' | 'payments';
/** The three prints of a payroll, named for labor or staff. */
export const printsFor = (category: EmployeeCategory): Record<PrintKind, { title: string; icon: string; about: string }> => {
  const w = PAY[category];
  return {
    register: { title: w.register, icon: 'Table', about: `Every ${w.one} with days, pay and a box to sign.` },
    slips: { title: w.slips, icon: 'Receipt', about: `One ${w.slip.toLowerCase()} a ${w.one}, two to a page.` },
    payments: { title: 'Payment register', icon: 'Banknote', about: `What each ${w.one} is paid, how, and when.` },
  };
};
const DONE = ['finalized', 'paid'];
/** The language of a slip: both side by side, English only or Urdu only (right to left). */
export type SlipLanguage = 'both' | 'en' | 'ur';
/** Business rules wageSlipLanguage (labor) and payslipLanguage (staff): both, choose (picked when printing) or en. */
export const slipRule = (settings: Record<string, unknown> | undefined, category: EmployeeCategory) =>
  String(settings?.[category === 'labor' ? 'wageSlipLanguage' : 'payslipLanguage'] ?? 'both') as 'both' | 'choose' | 'en';
const num = (n: number) => String(Math.round(n * 100) / 100);

/** Payroll → a payroll → Print: the wage register, the wage slips or the payment register, ready for paper, PDF and Excel. */
export function PayrollPrintPage() {
  const { id = '', kind = 'register' } = useParams();
  const [params] = useSearchParams();
  const only = params.get('item');
  const fmt = useFormat();
  const { me } = useAuth();
  const cat = useCategory(), w = PAY[cat], PRINTS = printsFor(cat);
  const rule = slipRule(me?.settings, cat);
  const [picked, setPicked] = useState<'en' | 'ur'>('en');
  const slipLang: SlipLanguage = rule === 'choose' ? picked : rule;
  const q = useQuery({ queryKey: ['payroll', 'run', id, 'print'], queryFn: () => get<PayrollPrint>(`${PAYROLL_RUNS}/${id}/print`) });
  const what = (kind in PRINTS ? kind : 'register') as PrintKind;
  const p = q.data;
  const back = <Link to={runPath(cat, id)} className="back-link no-print"><Icon name="ArrowLeft" size={16} />{p ? `Payroll ${p.run.number}` : 'Payroll'}</Link>;
  if (!p) return <div className="report-page">{back}<TableState loading={q.isLoading} error={q.error} /></div>;

  // A reversed payroll prints as it was, marked so; otherwise only the people it still pays.
  const items = p.items.filter((i) => (i.active || p.run.status === 'reversed') && (!only || i.id === only));
  const period = `${fmt.date(p.run.from)} to ${fmt.date(p.run.to)}`;
  const many = new Set(items.map((i) => i.site)).size > 1;
  const total = (k: keyof Pick<PayrollPrintItem, 'daysPaid' | 'overtimeHours' | 'basic' | 'overtime' | 'allowances' | 'gross' | 'deductions' | 'advances' | 'net'>) => items.reduce((s, i) => s + i[k], 0);
  const draft = !DONE.includes(p.run.status) && p.run.status !== 'reversed';
  const title = `${PRINTS[what].title} ${p.run.number}`;
  const excel = () => what === 'payments'
    ? [['Slip number', 'Employee number', 'Name', 'CNIC', 'Site', 'Paid by', 'Bank', 'Account title', 'Account number', 'Net', 'Paid on', 'Marked by'],
      ...items.map((i) => [i.slipNumber ?? '', i.employee.number, i.employee.name, i.cnic ?? '', i.site, i.payment?.method ?? '', i.payment?.bank ?? '', i.payment?.title ?? '', i.payment?.account ?? '', i.net, i.paidOn ? fmt.date(i.paidOn) : '', i.paidBy ?? ''])]
    : what === 'slips'
      ? [['Slip number', 'Employee number', 'Name', 'Line', 'Quantity', 'Rate', 'Amount'],
        ...items.flatMap((i) => [...i.lines.map((l) => [i.slipNumber ?? '', i.employee.number, i.employee.name, l.label, l.quantity ?? '', l.rate ?? '', signed(l.kind, l.amount)]),
          [i.slipNumber ?? '', i.employee.number, i.employee.name, 'Net to pay', '', '', i.net]])]
      : [['Employee number', 'Name', "Father's name", 'Designation', 'Site', 'Days paid', 'Overtime hours', w.basic, 'Overtime', 'Allowances', 'Gross', 'Deductions', 'Advances', 'Rounding', 'Net'],
        ...items.map((i) => [i.employee.number, i.employee.name, i.fatherName ?? '', i.designation, i.site, i.daysPaid, i.overtimeHours, i.basic, i.overtime, i.allowances, i.gross, i.deductions, i.advances, i.rounding, i.net])];

  return (
    <div className={`report-page${what === 'slips' ? '' : ' wide-paper'}`}>
      {back}
      <PageHeader title={title} badge={<Badge tone={RUN_WORDS[p.run.status].tone}>{RUN_WORDS[p.run.status].text}</Badge>}
        subtitle={<>{placeOf(p.run)} · {period}</>} actions={<ExportButtons name={title} disabled={!items.length} rows={excel} />} />
      <nav className="segmented print-tabs no-print" aria-label="Print">
        {(Object.keys(PRINTS) as PrintKind[]).map((k) => <Link key={k} to={`${runPath(cat, id)}/print/${k}${only ? `?item=${only}` : ''}`} className={k === what ? 'on' : ''} aria-current={k === what ? 'page' : undefined}>{PRINTS[k].title}</Link>)}
      </nav>
      {draft && <div className="alert warn" role="status">This payroll is not finalized yet: the figures can still change{what === 'slips' ? ', and the slips have no number' : ''}.</div>}
      {p.run.status === 'reversed' && <div className="alert danger" role="status">Reversed{p.run.reverseReason ? `: ${p.run.reverseReason}` : ''}. Printed only for the record.</div>}
      {what !== 'slips' && <PrintHead title={`${PRINTS[what].title} ${p.run.number}`} details={[placeOf(p.run), period, RUN_WORDS[p.run.status].text]} />}

      {what === 'register' && <div className="table-wrap table-scroll">
        <table className="grid register-print">
          <thead><tr><th className="num">#</th><th>Name</th><th>Father&apos;s name</th><th>Designation</th>{many && <th>Site</th>}<th className="num">Days</th><th className="num">OT h</th>
            <th className="num">{w.basic}</th><th className="num">Overtime</th><th className="num">Allowances</th><th className="num">Gross</th><th className="num">Deductions</th><th className="num">Advances</th><th className="num">Net</th><th className="sign-cell">Signature or thumb</th></tr></thead>
          <tbody>{items.map((i, k) => (
            <tr key={i.id}>
              <td className="num">{k + 1}</td>
              <td><span className="cell-main">{i.employee.name}</span><div className="cell-sub"><span className="code">{i.employee.number}</span></div></td>
              <td>{i.fatherName ?? ''}</td><td>{i.designation}</td>{many && <td>{i.site}</td>}
              <td className="num">{num(i.daysPaid)}</td><td className="num">{num(i.overtimeHours)}</td>
              <td className="num nowrap">{fmt.money(i.basic)}</td><td className="num nowrap">{fmt.money(i.overtime)}</td><td className="num nowrap">{fmt.money(i.allowances)}</td>
              <td className="num nowrap">{fmt.money(i.gross)}</td><td className="num nowrap">{fmt.money(i.deductions)}</td><td className="num nowrap">{fmt.money(i.advances)}</td>
              <td className="num nowrap"><strong>{fmt.money(i.net)}</strong></td><td className="sign-cell" />
            </tr>
          ))}</tbody>
          <tfoot><tr><th colSpan={many ? 5 : 4}>Total, {people(cat, items.length)}</th>
            <td className="num">{num(total('daysPaid'))}</td><td className="num">{num(total('overtimeHours'))}</td>
            {(['basic', 'overtime', 'allowances', 'gross', 'deductions', 'advances'] as const).map((k) => <td key={k} className="num nowrap">{fmt.money(total(k))}</td>)}
            <td className="num nowrap"><strong>{fmt.money(total('net'))}</strong></td><td /></tr></tfoot>
        </table>
        <Signatures run={p.run} />
      </div>}

      {what === 'payments' && <div className="table-wrap table-scroll">
        <table className="grid register-print">
          <thead><tr><th className="num">#</th><th>Name</th><th>CNIC</th>{many && <th>Site</th>}<th>Paid by</th><th>Account</th><th className="num">Net</th><th>Paid on</th><th className="sign-cell">Signature or thumb</th></tr></thead>
          <tbody>{items.map((i, k) => (
            <tr key={i.id}>
              <td className="num">{k + 1}</td>
              <td><span className="cell-main">{i.employee.name}</span><div className="cell-sub"><span className="code">{i.employee.number}</span>{i.slipNumber && <> · {i.slipNumber}</>}</div></td>
              <td className="nowrap">{i.cnic ? cnic(i.cnic) : ''}</td>{many && <td>{i.site}</td>}
              <td>{i.payment ? i.payment.method ?? '' : <span className="muted">Hidden</span>}</td>
              <td>{i.payment && (i.payment.account || i.payment.bank) ? <>{i.payment.bank}{i.payment.account && <div className="cell-sub">{i.payment.title ? `${i.payment.title} · ` : ''}{i.payment.account}</div>}</> : ''}</td>
              <td className="num nowrap"><strong>{fmt.money(i.net)}</strong></td>
              <td className="nowrap">{i.paidOn ? <>{fmt.date(i.paidOn)}<div className="cell-sub">{i.paidBy}</div></> : <span className="muted">Not yet</span>}</td>
              <td className="sign-cell" />
            </tr>
          ))}</tbody>
          <tfoot><tr><th colSpan={many ? 6 : 5}>Total, {people(cat, items.length)}; paid {fmt.money(items.filter((i) => i.paidOn).reduce((s, i) => s + i.net, 0))}, not yet {fmt.money(items.filter((i) => !i.paidOn).reduce((s, i) => s + i.net, 0))}</th>
            <td className="num nowrap"><strong>{fmt.money(total('net'))}</strong></td><td /><td /></tr></tfoot>
        </table>
        {items.some((i) => !i.payment) && <p className="muted no-print">How {w.many} are paid is shown only to people who may see wages.</p>}
        <Signatures run={p.run} />
      </div>}

      {what === 'slips' && rule === 'choose' && <div className="no-print slip-language"><Segmented<'en' | 'ur'> label="Language of the slips" value={picked} onChange={setPicked} options={[{ value: 'en', label: 'English' }, { value: 'ur', label: 'اردو' }]} /></div>}
      {what === 'slips' && <div className="slip-sheet">{items.map((i) => <Slip key={i.id} i={i} p={p} draft={draft} category={cat} lang={slipLang} />)}</div>}
      <TableState empty={!items.length} emptyText="Nobody is paid in this payroll." />
    </div>
  );
}

const signed = (kind: string, amount: number) => (kind === 'deduction' || kind === 'advance' ? -Math.abs(amount) : amount);
const cnic = (c: string) => (c.length === 13 ? `${c.slice(0, 5)}-${c.slice(5, 12)}-${c.slice(12)}` : c);

/** Prepared, approved, paid out: boxes to sign at the foot of a register. */
function Signatures({ run }: { run: PayrollPrint['run'] }) {
  return <div className="sign-row">
    <div><span>Prepared by</span><strong>{run.calculatedBy}</strong></div>
    <div><span>Approved by</span><strong>{run.approvedBy ?? ''}</strong></div>
    <div><span>Paid out by</span><strong /></div>
  </div>;
}

/** A label in the slip's language; with both: "Name / نام" in one box. */
export const say = (w: readonly [string, string], lang: SlipLanguage): ReactNode =>
  lang === 'en' ? w[0] : lang === 'ur' ? w[1] : <>{w[0]} <span lang="ur" dir="rtl">{w[1]}</span></>;

function Slip({ i, p, draft, category, lang }: { i: PayrollPrintItem; p: PayrollPrint; draft: boolean; category: EmployeeCategory; lang: SlipLanguage }) {
  const SLIP = slipWords(category);
  const lineLabel = (l: PayrollPrintItem['lines'][number]) => (lang === 'ur' ? LINE_UR[l.code] ?? l.label : lang === 'en' ? l.label
    : <>{l.label} <span lang="ur" dir="rtl" className="muted">{LINE_UR[l.code] ?? ''}</span></>);
  const fmt = useFormat();
  const { me } = useAuth();
  const sign = (k: string) => (k === 'deduction' || k === 'advance' ? '−' : '');
  const row = (w: readonly [string, string], v: ReactNode) => <div><dt>{say(w, lang)}</dt><dd>{v}</dd></div>;
  return (
    <article className="slip" aria-label={`${SLIP.title[0]} ${i.employee.name}`} {...(lang === 'ur' ? { lang: 'ur', dir: 'rtl' } : {})}>
      <header className="slip-head">
        <BrandMark size={20} />
        <div><div className="slip-company">{me?.company?.name}</div><div className="slip-title">{say(SLIP.title, lang)}</div></div>
        <div className="slip-number">{i.slipNumber ? <>{say(SLIP.number, lang)}<strong>{i.slipNumber}</strong></> : <strong className="text-danger">{say(SLIP.draft, lang)}</strong>}</div>
      </header>
      {p.run.status === 'reversed' && <p className="text-danger slip-note">{say(SLIP.reversed, lang)}</p>}
      <dl className="slip-facts">
        {row(SLIP.name, <strong>{i.employee.name}</strong>)}
        {row(SLIP.father, i.fatherName ?? '')}
        {row(SLIP.employee, <span className="code">{i.employee.number}</span>)}
        {row(SLIP.cnic, i.cnic ? cnic(i.cnic) : '')}
        {row(SLIP.designation, i.designation)}
        {row(SLIP.site, i.site)}
        {row(SLIP.period, `${fmt.date(p.run.from)} – ${fmt.date(p.run.to)}`)}
        {row(SLIP.daysPaid, `${num(i.daysPaid)}${i.overtimeHours ? ` · ${num(i.overtimeHours)} OT h` : ''}`)}
      </dl>
      <table className="grid slip-lines">
        <thead><tr><th>{say(SLIP.line, lang)}</th><th className="num">{say(SLIP.quantity, lang)}</th><th className="num">{say(SLIP.rate, lang)}</th><th className="num">{say(SLIP.amount, lang)}</th></tr></thead>
        <tbody>
          {i.lines.map((l, k) => <tr key={k}><td>{lineLabel(l)}</td>
            <td className="num">{l.quantity == null ? '' : num(l.quantity)}</td><td className="num nowrap">{l.rate == null ? '' : fmt.money(l.rate)}</td>
            <td className="num nowrap">{sign(l.kind)}{fmt.money(Math.abs(l.amount))}</td></tr>)}
          <tr><th scope="row" colSpan={3}>{say(SLIP.gross, lang)}</th><td className="num nowrap">{fmt.money(i.gross)}</td></tr>
          <tr className="slip-net"><th scope="row" colSpan={3}>{say(SLIP.net, lang)}</th><td className="num nowrap"><strong>{fmt.money(i.net)}</strong></td></tr>
        </tbody>
      </table>
      <footer className="slip-foot">
        <div className="slip-paid"><span className="muted">{say(SLIP.paidOn, lang)}</span><strong>{i.paidOn ? fmt.date(i.paidOn) : say(SLIP.notPaid, lang)}</strong></div>
        <div className="slip-sign">{say(SLIP.sign, lang)}</div>
      </footer>
      {draft && <div className="slip-watermark" aria-hidden>DRAFT</div>}
    </article>
  );
}
