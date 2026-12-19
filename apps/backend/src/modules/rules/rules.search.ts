import { can, hasRight, RULES } from '@wfp/shared';
import { loadAccess } from '../../services/access';
import type { SearchProvider } from '../../services/search';

/** HR and payroll rules by their question, section or explanation. */
export const rulesSearch: SearchProvider[] = [{
  type: 'rule',
  allowed: (ctx) => ctx.role !== 'platform_owner',
  search: async (tx, ctx, q, limit) => {
    const a = await loadAccess(tx, ctx, { switchedOff: true });
    if (ctx.role !== 'company_owner' && !hasRight(a, 'rules.change') && !hasRight(a, 'rules.approve') && !can(a, 'payroll')) return [];
    const words = q.text.toLowerCase().split(/\s+/);
    return RULES.filter((r) => { const t = `${r.question} ${r.section} ${r.help ?? ''}`.toLowerCase(); return words.every((w) => t.includes(w)); }).slice(0, limit)
      .map((r) => ({ type: 'rule', typeLabel: 'Rule', icon: 'Scale', id: r.key, title: r.question, subtitle: r.section, link: `/rules/${r.key}` }));
  },
}];
