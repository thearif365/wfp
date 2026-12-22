import { can, formatDate, formatMoney } from '@wfp/shared';
import { loadAccess } from '../../services/access';
import type { SearchProvider } from '../../services/search';
import { getSettings } from '../../services/settings';
import { listAdvances } from './advances.service';

const STATE = { open: 'Being recovered', recovered: 'Paid back', cancelled: 'Cancelled' } as const;

/** Advances by number, the person's name or number, at the sites the reader may see in Payroll. */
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
}];
