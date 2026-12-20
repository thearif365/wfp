import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { monthTotals } from '@wfp/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { MONTH, monthName, OVERTIME_WORDS, sheetLink, weekdayOf, type MonthPage } from '@/lib/attendance';
import { useFormat } from '@/lib/format';
import { MonthPick } from './MonthPick';

/** The Attendance tab of a person: one month, day by day, with what it adds up to. */
export function PersonMonth({ id, lastDay }: { id: string; lastDay: string | null }) {
  const fmt = useFormat();
  const today = fmt.today(), now = today.slice(0, 7);
  const [month, setMonth] = useState(lastDay && lastDay < today ? lastDay.slice(0, 7) : now);
  const data = useQuery({ queryKey: ['attendance', 'month', 'person', id, month], queryFn: () => get<MonthPage>(`${MONTH}?month=${month}&employeeId=${id}`), placeholderData: keepPreviousData });
  const d = data.data, person = d?.rows[0];
  const days = (person?.days ?? []).flatMap((x, i) => { const date = `${d!.month}-${String(i + 1).padStart(2, '0')}`; return x && date <= d!.today ? [{ ...x, date }] : []; });
  const t = monthTotals(days);
  const sums: [string, number | string][] = [['Present', t.present], ['Half day', t.half], ['Absent', t.absent], ['On leave', t.leave], ['Holiday', t.holiday], ['Hours', t.hours], ['Overtime approved', `${t.overtime} h`]];
  if (t.overtimeWaiting) sums.push(['Overtime waits', `${t.overtimeWaiting} h`]);
  return (
    <section>
      <div className="filters no-print"><MonthPick month={month} last={now} onChange={setMonth} /></div>
      <h2 className="print-only">{monthName(d?.month ?? month)}</h2>
      {person && <dl className="month-sums">{sums.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      <div className="table-wrap">
        <table className="grid phone-cards phone-list">
          <thead><tr><th>Date</th><th>Site</th><th>Mark</th><th className="num">Hours</th><th className="num">Overtime</th><th>Note</th></tr></thead>
          <tbody>{days.map(({ date, mark: m, off, siteId }) => (
            <tr key={date}>
              <td className="card-title nowrap"><span><Link to={sheetLink({ site: { id: siteId }, date, category: person!.category })}>{fmt.date(date)}</Link> <span className="cell-sub">{weekdayOf(date)}</span></span></td>
              <td data-label="Site">{d!.sites.find((s) => s.id === siteId)?.name}</td>
              <td data-label="Mark">{m ? <span>{m.name}{m.draft && <span className="cell-sub"> Draft</span>}</span> : <span className="muted">{off ?? 'Not marked'}</span>}</td>
              <td data-label="Hours" className="num">{m?.hours || ''}</td>
              <td data-label="Overtime" className="num"><div>{m?.overtime ? `${m.overtime} h` : ''}</div>{!!m?.overtime && m.overtimeStatus !== 'none' && <div className="cell-sub">{OVERTIME_WORDS[m.overtimeStatus].text}</div>}</td>
              <td data-label="Note" dir="auto">{m?.remarks}</td>
            </tr>
          ))}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!d && !days.length} emptyText="No days to show in this month." />
      </div>
    </section>
  );
}
