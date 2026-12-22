import { can, formatDate, formatMoney, payrollLink, RUN_WORDS } from '@wfp/shared';
import { loadAccess } from '../../services/access';
import type { SearchProvider } from '../../services/search';
import { getSettings } from '../../services/settings';
import { listAdvances } from './advances.service';
import { listRuns } from './runs.service';

const STATE = { open: 'Being recovered', recovered: 'Paid back', cancelled: 'Cancelled' } as const;

/** Advances by number, the person's name or number; payrolls by number or place; at the sites the reader may see in Payroll. */
export const payrollSearch: SearchProvider[] = [{
  type: 'advance',
  allowed: (ctx) => ctx.role !== 'platform_owner',
  search: async (tx, ctx, q, limit) => {
    if (!q.text || !can(await loadAccess(tx, ctx, { switchedOff: true }), 'payroll')) return [];
    const s = await getSettings(tx, ctx.tenantId!);
    const format = String(s.dateFormat ?? 'DD/MM/YYYY');
    const { rows } = await listAdvances(tx, ctx, { q: q.text, state: 'all', pageSize: limit });
    return rows.map((a) => ({
      type: 'advance', typeLabel: 'Advance', icon: 'HandCoins', id: a.id, title: `${a.employee.name}: advance ${a.number}`, date: a.givenOn,
      subtitle: [a.employee.number, formatDate(a.givenOn, format), formatMoney(a.amount), `left ${formatMoney(a.left)}`, STATE[a.state]].join(' · '),
      link: `/payroll/advances?${new URLSearchParams({ state: 'all', q: a.number, open: a.id })}`,
    }));
  },
}, {
  type: 'payroll',
  allowed: (ctx) => ctx.role !== 'platform_owner',
  search: async (tx, ctx, q, limit) => {
    if (!q.text || !can(await loadAccess(tx, ctx, { switchedOff: true }), 'payroll')) return [];
    const s = await getSettings(tx, ctx.tenantId!);
    const format = String(s.dateFormat ?? 'DD/MM/YYYY');
    const rows = [...(await listRuns(tx, ctx, { category: 'labor', q: q.text, status: 'all', pageSize: limit })).rows, ...(await listRuns(tx, ctx, { category: 'staff', q: q.text, status: 'all', pageSize: limit })).rows]
      .sort((a, b) => (a.from < b.from ? 1 : -1)).slice(0, limit);
    return rows.map((r) => ({
      type: 'payroll', typeLabel: r.category === 'staff' ? 'Staff payroll' : 'Labor payroll', icon: r.category === 'staff' ? 'Banknote' : 'Wallet', id: r.id, date: r.from,
      title: `Payroll ${r.number}: ${r.scope === 'company' ? 'whole company' : r.place?.name ?? ''}`,
      subtitle: [`${formatDate(r.from, format)} to ${formatDate(r.to, format)}`, `${r.people} people`, `net ${formatMoney(r.net)}`, RUN_WORDS[r.status].text].join(' · '),
      link: payrollLink(r.category, r.id),
    }));
  },
}];
