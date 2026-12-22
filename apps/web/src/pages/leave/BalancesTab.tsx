import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { can, todayIn, type AdjustmentKind, type BalancePage, type BalanceRow } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Box } from '@/components/PersonPicker';
import { Field, FormDialog, ListHeader, Pager, Segmented, TableState } from '@/components/ui';
import { get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ADJUSTMENTS, BALANCES, dayCount, monthLabel, thisMonth } from '@/lib/leave';
import { useWholeList } from '@/lib/wholeList';

const signed = (n: number) => (n > 0 ? `+${dayCount(n)}` : dayCount(n));

/** Paid leave per person for one month: what came from before, the allowance, HR's changes, what was used, and what is left. */
export function BalancesTab({ tabs, sites, scoped }: { tabs: React.ReactNode; sites: { id: string; name: string }[]; scoped: string }) {
  const qc = useQueryClient();
  const { me } = useAuth();
  const today = todayIn(String(me!.settings.timezone ?? 'Asia/Karachi'));
  const [month, setMonth] = useState(thisMonth(today));
  const [category, setCategory] = useState('');
  const [siteId, setSiteId] = useState('');
  const [typed, setTyped] = useState(''), [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [adjusting, setAdjusting] = useState<{ row: BalanceRow; kind: AdjustmentKind; days: string; reason: string } | null>(null);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);
  useEffect(() => setPage(1), [q, month, category, siteId, scoped]);

  const key = new URLSearchParams({ month, category, q, siteId: scoped || siteId }).toString();
  const load = (p: number, size = '') => get<BalancePage>(`${BALANCES}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['leave', 'balances', key, page], queryFn: () => load(page), enabled: /^\d{4}-\d{2}$/.test(month), placeholderData: keepPreviousData });
  const { all, rows, pages, loadAll } = useWholeList<BalanceRow>(key, data, load);
  const d = data.data;
  const adjust = useMutation({
    mutationFn: (a: NonNullable<typeof adjusting>) => post(ADJUSTMENTS, { employeeId: a.row.employee.id, month, kind: a.kind, days: Number(a.days), reason: a.reason }),
    onSuccess: () => { setAdjusting(null); void qc.invalidateQueries({ queryKey: ['leave'] }); },
  });
  const mayAdjust = (r: BalanceRow) => can(me!, 'leave', 'change', r.site.id);
  const siteName = sites.find((s) => s.id === (scoped || siteId))?.name;
  const excel = () => [
    ['Month', 'Number', 'Name', 'Labor or staff', 'Site', 'From before', 'Opening balance', 'Allowance', 'Changes by HR', 'Used', 'Waiting', 'Left'],
    ...rows.map((r) => [monthLabel(r.month), r.employee.number, r.employee.name, r.employee.category === 'labor' ? 'Labor' : 'Staff', r.site.name, r.carried, r.opening ? 'Yes' : '', r.allowance, r.change, r.used, r.waiting, r.left]),
  ];
  return (
    <>
      <ListHeader title="Leave" subtitle="Paid leave per person. Days not used expire or carry forward as the leave rules say." search={typed} onSearch={setTyped}
        tools={<ExportButtons name={`Leave balances ${month}`} disabled={!rows.length} rows={excel} prepare={loadAll} />}
        filters={<>
          {tabs}
          <label className="from-to">Month<input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
          <select aria-label="Labor or staff" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Labor and staff</option><option value="staff">Staff</option><option value="labor">Labor</option></select>
          {!scoped && sites.length > 1 && <select aria-label="Site" value={siteId} onChange={(e) => setSiteId(e.target.value)}><option value="">All sites</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        </>} />
      <PrintHead title="Leave balances" details={[monthLabel(month), category === 'labor' ? 'Labor' : category === 'staff' ? 'Staff' : '', siteName, q && `Filter: ${q}`, !all && pages > 1 && `page ${page} of ${pages}`]} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards phone-list">
          <thead><tr><th>Name</th><th>Site</th><th className="num">From before</th><th className="num">Allowance</th><th className="num">Changes</th><th className="num">Used</th><th className="num">Waiting</th><th className="num">Left</th><th className="no-print" aria-label="Buttons" /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td className="card-title"><span className="cell-main">{r.employee.name}</span><div className="cell-sub"><span className="code">{r.employee.number}</span> · {r.employee.category === 'labor' ? 'Labor' : 'Staff'}</div></td>
              <td data-label="Site">{r.site.name}</td>
              <td data-label="From before" className="num">{dayCount(r.carried)}{r.opening && <div className="cell-sub">Opening balance</div>}</td>
              <td data-label="Allowance" className="num">{dayCount(r.allowance)}</td>
              <td data-label="Changes" className="num">{r.change ? signed(r.change) : ''}</td>
              <td data-label="Used" className="num">{dayCount(r.used)}</td>
              <td data-label="Waiting" className="num">{r.waiting ? dayCount(r.waiting) : ''}</td>
              <td data-label="Left" className="num"><strong className={r.left < 0 ? 'text-danger' : undefined}>{dayCount(r.left)}</strong></td>
              <td className="no-print">{mayAdjust(r) && <button type="button" className="btn small" onClick={() => { adjust.reset(); setAdjusting({ row: r, kind: 'change', days: '', reason: '' }); }}>Change</button>}</td>
            </tr>
          ))}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!d && !d.rows.length} emptyText={q || siteId || category ? 'Nobody matches.' : 'Nobody worked in this month.'} />
      </div>
      {d && d.total > 0 && <Pager total={d.total} one="person" many="people" page={page} pages={all ? 1 : pages} onPage={setPage} />}

      <FormDialog open={!!adjusting} onClose={() => setAdjusting(null)} title="Change the balance" doneText="Saved. The balance is changed." subtitle={adjusting && `${adjusting.row.employee.name}, ${monthLabel(month)}`} busy={adjust.isPending} error={adjust.error}
        onSubmit={() => adjusting && adjust.mutate(adjusting)}>
        {adjusting && <>
          <Box label="What" full><Segmented label="What" value={adjusting.kind} onChange={(kind) => setAdjusting({ ...adjusting, kind })}
            options={[{ value: 'change', label: 'Add or take days' }, { value: 'opening', label: 'Set the balance at the start of the month' }]} /></Box>
          <Field label="Days" hint={adjusting.kind === 'change' ? 'Write -2 to take two days away.' : 'What came before this month no longer counts.'} needed>
            <input type="number" step="0.5" value={adjusting.days} onChange={(e) => setAdjusting({ ...adjusting, days: e.target.value })} /></Field>
          <Field label="Reason" needed span="full"><input dir="auto" value={adjusting.reason} maxLength={250} onChange={(e) => setAdjusting({ ...adjusting, reason: e.target.value })} /></Field>
        </>}
      </FormDialog>
    </>
  );
}
