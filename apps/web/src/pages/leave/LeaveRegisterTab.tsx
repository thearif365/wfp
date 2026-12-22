import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { can, type LeaveRegisterPage } from '@wfp/shared';
import { Link } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { ListHeader, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dayCount, LEAVE } from '@/lib/leave';
import { useRegisterFilters } from './RegisterFilters';

/** Leave register: per person, the days of each kind of leave on the register in a period, and the paid leave left at its end. */
export function LeaveRegisterTab({ tabs, sites, scoped }: { tabs: React.ReactNode; sites: { id: string; name: string }[]; scoped: string }) {
  const f = useRegisterFilters(sites, scoped);
  const data = useQuery({ queryKey: ['leave', 'register', f.key], queryFn: () => get<LeaveRegisterPage>(`${LEAVE}/register?${f.key}`), enabled: f.ready, placeholderData: keepPreviousData });
  const d = data.data, rows = d?.rows ?? [], kinds = d?.kinds ?? [];
  const { me } = useAuth();
  const many = sites.length > 1, opens = can(me!, 'employees');
  const excel = () => [
    ['From', 'To', 'Number', 'Name', 'Labor or staff', 'Site', ...kinds.map((k) => `${k.code} ${k.name}`), 'All paid leave', 'All unpaid leave', 'Paid leave left'],
    ...rows.map((r) => [d!.from, d!.to, r.employee.number, r.employee.name, r.employee.category === 'labor' ? 'Labor' : 'Staff', r.site.name, ...kinds.map((k) => r.days[k.code] ?? 0), r.paid, r.unpaid, r.left]),
    ['', '', '', 'Total', '', '', ...kinds.map((k) => d!.totals.days[k.code] ?? 0), d?.totals.paid ?? 0, d?.totals.unpaid ?? 0, ''],
  ];
  return (
    <>
      <ListHeader title="Leave" subtitle="Leave register: the days of leave each person had in the period, from the register." search={f.typed} onSearch={f.setTyped}
        tools={<ExportButtons name={`Leave register ${f.from} to ${f.to}`} disabled={!rows.length} rows={excel} />}
        filters={<>{tabs}{f.filters}</>} />
      <PrintHead title="Leave register" details={f.details} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list">
          <thead><tr>
            <th>Name</th>{many && <th>Site</th>}
            {kinds.map((k) => <th key={k.code} className="num" title={k.name}><span className={`mark-chip ${k.paid ? 'paid_leave' : 'unpaid_leave'}`}>{k.code}</span></th>)}
            <th className="num">All paid</th><th className="num">All unpaid</th><th className="num">Left</th>
          </tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td className="card-title">{opens ? <Link className="cell-main" to={`/employees/person/${r.employee.id}?tab=leave`}>{r.employee.name}</Link> : <span className="cell-main">{r.employee.name}</span>}<div className="cell-sub"><span className="code">{r.employee.number}</span> · {r.employee.category === 'labor' ? 'Labor' : 'Staff'}</div></td>
              {many && <td data-label="Site">{r.site.name}</td>}
              {kinds.map((k) => <td key={k.code} data-label={k.name} className="num">{r.days[k.code] ? dayCount(r.days[k.code]!) : ''}</td>)}
              <td data-label="All paid leave" className="num">{dayCount(r.paid)}</td>
              <td data-label="All unpaid leave" className="num">{r.unpaid ? dayCount(r.unpaid) : ''}</td>
              <td data-label="Paid leave left" className="num"><strong className={r.left < 0 ? 'text-danger' : undefined}>{dayCount(r.left)}</strong></td>
            </tr>
          ))}</tbody>
          {rows.length > 0 && <tfoot><tr>
            <th scope="row">Total, {rows.length === 1 ? '1 person' : `${rows.length} people`}</th>{many && <td />}
            {kinds.map((k) => <td key={k.code} className="num">{d!.totals.days[k.code] ? dayCount(d!.totals.days[k.code]!) : ''}</td>)}
            <td className="num">{dayCount(d!.totals.paid)}</td><td className="num">{dayCount(d!.totals.unpaid)}</td><td />
          </tr></tfoot>}
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!d && !rows.length} emptyText={f.filtered ? 'Nobody matches.' : 'Nobody had leave in this period.'} />
      </div>
      {rows.length > 0 && <p className="muted">Paid leave left is at the end of the month of the last day.{opens && ' Open a name to see that person\'s leave month by month.'}</p>}
    </>
  );
}
