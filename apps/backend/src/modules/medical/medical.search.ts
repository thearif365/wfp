import { can, formatDate } from '@wfp/shared';
import { loadAccess } from '../../services/access';
import type { SearchProvider } from '../../services/search';
import { getSettings } from '../../services/settings';
import { listMedical } from './medical.service';

const STATE = { pending: 'Waiting', approved: 'Approved', refused: 'Refused', cancelled: 'Cancelled' } as const;

/** Medical leave by the person's name or number, at the sites the reader may see in Medical Leave. */
export const medicalSearch: SearchProvider[] = [{
  type: 'medical',
  allowed: (ctx) => ctx.role !== 'platform_owner',
  search: async (tx, ctx, q, limit) => {
    if (!q.text || !can(await loadAccess(tx, ctx, { switchedOff: true }), 'medical')) return [];
    const format = String((await getSettings(tx, ctx.tenantId!)).dateFormat ?? 'DD/MM/YYYY');
    const { rows } = await listMedical(tx, ctx, { q: q.text, status: 'all', pageSize: limit });
    return rows.map((t) => ({
      type: 'medical', typeLabel: 'Medical leave', icon: 'Stethoscope', id: t.id, title: `${t.employee.name}: medical leave`, date: t.from,
      subtitle: [t.employee.number, t.from === t.to ? formatDate(t.from, format) : `${formatDate(t.from, format)} to ${formatDate(t.to, format)}`, `${t.days} ${t.days === 1 ? 'day' : 'days'}`, STATE[t.state]].join(' · '),
      link: `/medical-leave?${new URLSearchParams({ status: 'all', q: t.employee.number, open: t.id })}`,
    }));
  },
}];
