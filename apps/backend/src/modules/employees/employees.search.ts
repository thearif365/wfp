import { can, CATEGORY_LABELS } from '@wfp/shared';
import { loadAccess } from '../../services/access';
import type { SearchProvider } from '../../services/search';
import { listEmployees } from './employees.service';

/** Employees by name, number, father's name, CNIC or phone, at the sites the person may see. Never shows pay. */
export const employeesSearch: SearchProvider[] = [{
  type: 'employee',
  allowed: (ctx) => ctx.role !== 'platform_owner',
  search: async (tx, ctx, q, limit) => {
    if (!can(await loadAccess(tx, ctx, { switchedOff: true }), 'employees')) return [];
    const { rows } = await listEmployees(tx, ctx, { q: q.text, status: 'all', pageSize: limit });
    return rows.map((e) => ({
      type: 'employee', typeLabel: CATEGORY_LABELS[e.category], icon: e.category === 'labor' ? 'Hammer' : 'IdCard', id: e.id, title: e.name,
      subtitle: [e.number, e.designation.name, e.site.name, e.status === 'left' ? 'Left' : null].filter(Boolean).join(' · '), link: `/employees/${e.category}?open=${e.id}`,
    }));
  },
}];
