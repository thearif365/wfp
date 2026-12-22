import { useQuery } from '@tanstack/react-query';
import { can, type AdjustmentRow, type LeaveMonth, type LeavePage, type MedicalPage } from '@wfp/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormat } from '@/lib/format';
import { BALANCES, dayCount, days, LEAVE, LEAVE_WORDS, monthLabel } from '@/lib/leave';
import { MEDICAL, MEDICAL_STATE } from '@/lib/medical';

interface Balance { months: LeaveMonth[]; adjustments: AdjustmentRow[]; mayAdjust: boolean }
const signed = (n: number) => (n > 0 ? `+${dayCount(n)}` : dayCount(n));

/** The Leave tab of a person: for one year, the paid leave month by month, HR's changes, their leave and their medical leave. */
export function PersonLeave({ id, joined }: { id: string; joined: string }) {
  const fmt = useFormat();
  const { me } = useAuth();
  const today = fmt.today(), now = Number(today.slice(0, 4));
  const [year, setYear] = useState(now);
  const first = Math.min(Number(joined.slice(0, 4)), now);
  const years = Array.from({ length: now - first + 1 }, (_, i) => now - i);
  const seesLeave = can(me!, 'leave'), seesMedical = can(me!, 'medical');
  const upTo = year === now ? today.slice(0, 7) : `${year}-12`;
  const period = new URLSearchParams({ employeeId: id, status: 'all', from: `${year}-01-01`, to: `${year}-12-31`, pageSize: '500' }).toString();

  const balance = useQuery({ queryKey: ['leave', 'person', id, upTo], queryFn: () => get<Balance>(`${BALANCES}/${id}?month=${upTo}`), enabled: seesLeave });
  const leave = useQuery({ queryKey: ['leave', 'list', 'person', id, year], queryFn: () => get<LeavePage>(`${LEAVE}?${period}`), enabled: seesLeave });
  const medical = useQuery({ queryKey: ['medical', 'list', 'person', id, year], queryFn: () => get<MedicalPage>(`${MEDICAL}?${period}`), enabled: seesMedical });
  const months = (balance.data?.months ?? []).filter((m) => m.month.startsWith(`${year}-`)).reverse();
  const changes = (balance.data?.adjustments ?? []).filter((a) => a.month.startsWith(`${year}-`));
  const when = (r: { from: string; to: string }) => (r.from === r.to ? fmt.date(r.from) : `${fmt.date(r.from)} to ${fmt.date(r.to)}`);

  return (
    <section className="person-leave">
      <div className="filters no-print">
        <select aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
        {seesLeave && <Link className="btn ghost" to="/leave?tab=balances">All balances</Link>}
      </div>
      <h2 className="print-only">{year}</h2>

      {seesLeave && <>
        <h3>Paid leave, month by month</h3>
        <div className="table-wrap">
          <table className="grid phone-cards phone-list">
            <thead><tr><th>Month</th><th className="num">From before</th><th className="num">Allowance</th><th className="num">Changes by HR</th><th className="num">Used</th><th className="num">Left</th><th className="num">Goes on</th></tr></thead>
            <tbody>{months.map((m) => (
              <tr key={m.month}>
                <td className="card-title">{monthLabel(m.month)}</td>
                <td data-label="From before" className="num">{dayCount(m.carried)}{m.opening && <div className="cell-sub">Opening balance</div>}</td>
                <td data-label="Allowance" className="num">{dayCount(m.allowance)}</td>
                <td data-label="Changes by HR" className="num">{m.change ? signed(m.change) : ''}</td>
                <td data-label="Used" className="num">{m.used ? dayCount(m.used) : ''}</td>
                <td data-label="Left" className="num"><strong className={m.left < 0 ? 'text-danger' : undefined}>{dayCount(m.left)}</strong></td>
                <td data-label="Goes on" className="num">{dayCount(m.next)}</td>
              </tr>
            ))}</tbody>
          </table>
          <TableState loading={balance.isLoading} error={balance.error} empty={!!balance.data && !months.length} emptyText="Not employed in this year." />
        </div>

        {changes.length > 0 && <>
          <h3>Changes by HR</h3>
          <div className="table-wrap">
            <table className="grid phone-cards phone-list">
              <thead><tr><th>Month</th><th>What</th><th className="num">Days</th><th>Reason</th><th>By</th></tr></thead>
              <tbody>{changes.map((a) => (
                <tr key={a.id}>
                  <td className="card-title">{monthLabel(a.month)}</td>
                  <td data-label="What">{a.kind === 'opening' ? 'Balance at the start of the month' : 'Days added or taken'}</td>
                  <td data-label="Days" className="num">{a.kind === 'opening' ? dayCount(a.days) : signed(a.days)}</td>
                  <td data-label="Reason" dir="auto">{a.reason}</td>
                  <td data-label="By">{a.madeBy}<div className="cell-sub">{fmt.dayOf(a.madeAt)}</div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </>}

        <h3>Leave</h3>
        <div className="table-wrap">
          <table className="grid phone-cards phone-list">
            <thead><tr><th>Days</th><th>Kind</th><th>Reason</th><th>Status</th></tr></thead>
            <tbody>{(leave.data?.rows ?? []).map((r) => (
              <tr key={r.id}>
                <td className="card-title"><Link className="nowrap" to={`/leave?status=all&q=${encodeURIComponent(r.employee.number)}&open=${r.id}`}>{when(r)}</Link><div className="cell-sub">{days(r.days)}{r.unpaidDays > 0 && `, ${r.unpaidDays} unpaid`}</div></td>
                <td data-label="Kind"><span className={`mark-chip ${r.status.paid ? 'paid_leave' : 'unpaid_leave'}`}>{r.status.code}</span> {r.status.name}</td>
                <td data-label="Reason" dir="auto">{r.reason}</td>
                <td data-label="Status"><Badge tone={LEAVE_WORDS[r.state].tone}>{LEAVE_WORDS[r.state].text}</Badge>{r.note && <div className="cell-sub" dir="auto">{r.note}</div>}</td>
              </tr>
            ))}</tbody>
          </table>
          <TableState loading={leave.isLoading} error={leave.error} empty={!!leave.data && !leave.data.rows.length} emptyText="No leave in this year." />
        </div>
      </>}

      {seesMedical && <>
        <h3>Medical leave</h3>
        <div className="table-wrap">
          <table className="grid phone-cards phone-list">
            <thead><tr><th>Days</th><th>Note</th><th>Certificate</th><th>Status</th></tr></thead>
            <tbody>{(medical.data?.rows ?? []).map((r) => (
              <tr key={r.id}>
                <td className="card-title"><Link className="nowrap" to={`/medical-leave?status=all&q=${encodeURIComponent(r.employee.number)}&open=${r.id}`}>{when(r)}</Link><div className="cell-sub">{days(r.days)}{r.days > r.paidDays && `, ${r.days - r.paidDays} unpaid`}</div></td>
                <td data-label="Note" dir="auto">{r.note}{r.comment && <div className="cell-sub" dir="auto">HR: {r.comment}</div>}</td>
                <td data-label="Certificate">{r.certificate ? 'Added' : r.certificateNeeded ? <Badge tone="warn">Needed</Badge> : ''}</td>
                <td data-label="Status"><Badge tone={MEDICAL_STATE[r.state].tone}>{MEDICAL_STATE[r.state].text}</Badge></td>
              </tr>
            ))}</tbody>
          </table>
          <TableState loading={medical.isLoading} error={medical.error} empty={!!medical.data && !medical.data.rows.length} emptyText="No medical leave in this year." />
        </div>
      </>}
    </section>
  );
}
