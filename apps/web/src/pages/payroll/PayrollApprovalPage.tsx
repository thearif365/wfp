import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { RUN_WORDS, type PayrollRunPage, type PayrollRunRow } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ListHeader, Pager, Segmented, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { useFormat } from '@/lib/format';
import { PAYROLL_RUNS } from '@/lib/payroll';
import { useWholeList } from '@/lib/wholeList';
import { placeOf } from './PayrollListPage';
import { PAY, runPath } from '@/lib/payroll-words';

type Show = 'pending' | 'open' | 'approved' | 'finalized';
const SHOW: Record<Show, { label: string; empty: string }> = {
  pending: { label: 'Waiting for approval', empty: 'No payroll is waiting for approval.' },
  open: { label: 'Not sent yet', empty: 'Every payroll has been sent or approved.' },
  approved: { label: 'Approved, to finalize', empty: 'No approved payroll is waiting to be finalized.' },
  finalized: { label: 'Finalized, to pay', empty: 'No finalized payroll is waiting to be paid.' },
};

/** Payroll → Payroll Approval: the payrolls that wait for their next step. */
export function PayrollApprovalPage() {
  const fmt = useFormat();
  const [params] = useSearchParams();
  const [show, setShow] = useState<Show>(() => (Object.keys(SHOW).includes(params.get('status') ?? '') ? params.get('status') as Show : 'pending'));
  const [typed, setTyped] = useState(''), [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);
  useEffect(() => setPage(1), [q, show]);

  const key = new URLSearchParams({ status: show, ...(q ? { q } : {}) }).toString();
  const load = (p: number, size = '') => get<PayrollRunPage>(`${PAYROLL_RUNS}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['payroll', 'runs', key, page], queryFn: () => load(page), placeholderData: keepPreviousData });
  const { all, rows, pages, loadAll } = useWholeList<PayrollRunRow>(key, data, load);
  const d = data.data;
  const excel = () => [
    ['Number', 'Payroll', 'From', 'To', 'For', 'People', 'Gross', 'Deductions', 'Advances', 'Net', 'Status', 'Calculated by', 'Calculated on'],
    ...rows.map((r) => [r.number, PAY[r.category].title, fmt.date(r.from), fmt.date(r.to), placeOf(r), r.people, r.gross, r.deductions, r.advances, r.net, RUN_WORDS[r.status].text, r.calculatedBy, fmt.dayOf(r.calculatedAt)]),
  ];

  return (
    <div className="report-page">
      <ListHeader title="Payroll Approval" subtitle="Payrolls waiting for their next step. Open one to approve, send back, finalize or mark it paid." search={typed} onSearch={setTyped}
        tools={<ExportButtons name={`Payrolls, ${SHOW[show].label.toLowerCase()}`} disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<Segmented<Show> label="Show" value={show} onChange={setShow} options={(Object.keys(SHOW) as Show[]).map((s) => ({ value: s, label: SHOW[s].label }))} />} />
      <PrintHead title="Payroll approval" details={[SHOW[show].label, q && `Filter: ${q}`, !all && pages > 1 && `page ${page} of ${pages}`]} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list">
          <thead><tr><th>Payroll</th><th>Period</th><th>For</th><th className="num">People</th><th className="num">Net</th><th>Status</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td className="card-title"><Link to={runPath(r.category, r.id)} className="cell-main"><span className="code">{r.number}</span></Link><div className="cell-sub">{PAY[r.category].title}, {r.calculatedBy}, {fmt.dayOf(r.calculatedAt)}</div></td>
              <td data-label="Period" className="nowrap">{fmt.date(r.from)} – {fmt.date(r.to)}</td>
              <td data-label="For">{placeOf(r)}</td>
              <td data-label="People" className="num">{r.people}</td>
              <td data-label="Net" className="num nowrap"><strong>{fmt.money(r.net)}</strong></td>
              <td data-label="Status"><Badge tone={RUN_WORDS[r.status].tone}>{RUN_WORDS[r.status].text}</Badge>
                {r.blocking > 0 && <div className="cell-sub text-danger">{r.blocking === 1 ? '1 problem holds it up' : `${r.blocking} problems hold it up`}</div>}</td>
            </tr>
          ))}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!d && !d.rows.length} emptyText={q ? 'No payroll matches.' : SHOW[show].empty} />
      </div>
      {d && d.total > 0 && <Pager total={d.total} one="payroll" many="payrolls" page={page} pages={all ? 1 : pages} onPage={setPage} />}
    </div>
  );
}
