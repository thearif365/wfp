import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { can, type MedicalRegisterPage } from '@wfp/shared';
import { Link } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ListHeader, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { MEDICAL } from '@/lib/medical';
import { useRegisterFilters } from '../leave/RegisterFilters';

const blank = (n: number) => (n ? String(n) : '');

/** Medical leave register: per person, approved days in a period, paid and unpaid, days that used up ordinary leave, and what waits. */
export function MedicalRegisterTab({ tabs, sites, scoped }: { tabs: React.ReactNode; sites: { id: string; name: string }[]; scoped: string }) {
  const { me } = useAuth();
  const f = useRegisterFilters(sites, scoped);
  const data = useQuery({ queryKey: ['medical', 'register', f.key], queryFn: () => get<MedicalRegisterPage>(`${MEDICAL}/register?${f.key}`), enabled: f.ready, placeholderData: keepPreviousData });
  const d = data.data, rows = d?.rows ?? [], t = d?.totals;
  const many = sites.length > 1, opens = can(me!, 'employees');
  const excel = () => [
    ['From', 'To', 'Number', 'Name', 'Labor or staff', 'Site', 'Medical leaves', 'Days', 'Paid days', 'Unpaid days', 'Used up ordinary leave', 'Waiting for a decision', 'Certificate missing'],
    ...rows.map((r) => [d!.from, d!.to, r.employee.number, r.employee.name, r.employee.category === 'labor' ? 'Labor' : 'Staff', r.site.name, r.leaves, r.days, r.paid, r.unpaid, r.usesLeave, r.waiting, r.noCertificate]),
    ['', '', '', 'Total', '', '', t?.leaves ?? 0, t?.days ?? 0, t?.paid ?? 0, t?.unpaid ?? 0, t?.usesLeave ?? 0, t?.waiting ?? 0, t?.noCertificate ?? 0],
  ];
  return (
    <>
      <ListHeader title="Medical Leave" subtitle="Medical leave register: the approved days each person had in the period, and what still waits." search={f.typed} onSearch={f.setTyped}
        tools={<ExportButtons name={`Medical leave register ${f.from} to ${f.to}`} disabled={!rows.length} rows={excel} />}
        filters={<>{tabs}{f.filters}</>} />
      <PrintHead title="Medical leave register" details={f.details} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list">
          <thead><tr>
            <th>Name</th>{many && <th>Site</th>}<th className="num">Medical leaves</th><th className="num">Days</th><th className="num">Paid</th><th className="num">Unpaid</th>
            <th className="num">Used up leave</th><th>Still to do</th>
          </tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td className="card-title">
                {opens ? <Link className="cell-main" to={`/employees/person/${r.employee.id}?tab=leave`}>{r.employee.name}</Link> : <span className="cell-main">{r.employee.name}</span>}
                <div className="cell-sub"><span className="code">{r.employee.number}</span> · {r.employee.category === 'labor' ? 'Labor' : 'Staff'}</div>
              </td>
              {many && <td data-label="Site">{r.site.name}</td>}
              <td data-label="Medical leaves" className="num">{blank(r.leaves)}</td>
              <td data-label="Days" className="num"><strong>{r.days}</strong></td>
              <td data-label="Paid days" className="num">{blank(r.paid)}</td>
              <td data-label="Unpaid days" className="num">{blank(r.unpaid)}</td>
              <td data-label="Used up ordinary leave" className="num">{blank(r.usesLeave)}</td>
              <td data-label="Still to do">
                {r.waiting > 0 && <Badge tone="warn">{r.waiting === 1 ? '1 waits' : `${r.waiting} wait`}</Badge>}{' '}
                {r.noCertificate > 0 && <Badge tone="warn">{r.noCertificate === 1 ? 'Certificate missing' : `${r.noCertificate} certificates missing`}</Badge>}
              </td>
            </tr>
          ))}</tbody>
          {t && rows.length > 0 && <tfoot><tr>
            <th scope="row">Total, {rows.length === 1 ? '1 person' : `${rows.length} people`}</th>{many && <td />}
            <td className="num">{t.leaves}</td><td className="num">{t.days}</td><td className="num">{t.paid}</td><td className="num">{t.unpaid}</td><td className="num">{t.usesLeave}</td>
            <td>{[t.waiting && `${t.waiting} waiting`, t.noCertificate && `${t.noCertificate} without certificate`].filter(Boolean).join(', ')}</td>
          </tr></tfoot>}
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!d && !rows.length} emptyText={f.filtered ? 'Nobody matches.' : 'Nobody had medical leave in this period.'} />
      </div>
      {rows.length > 0 && <p className="muted">Waiting reports count no days until HR approves them.{opens && ' Open a name to see all leave of that person.'}</p>}
    </>
  );
}
