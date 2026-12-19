import type { SearchProvider } from '../../services/search';
import { containsAny } from '../../utils/where';

/** Platform owner: companies (code, name, phone, email, address, owner's User ID) and themes. */
export const platformSearch: SearchProvider[] = [
  {
    type: 'company',
    allowed: (ctx) => ctx.role === 'platform_owner',
    search: async (tx, _ctx, q, limit) => {
      const owners = await tx.user.findMany({
        where: { role: 'company_owner', ...containsAny(q.text, ['loginId', 'name']) }, select: { tenantId: true }, take: 50,
      });
      const rows = await tx.company.findMany({
        where: { OR: [containsAny(q.text, ['code', 'name', 'phone', 'email', 'address']), { id: { in: owners.map((o) => o.tenantId!).filter(Boolean) } }] },
        take: limit, orderBy: { name: 'asc' },
      });
      return rows.map((c) => ({
        type: 'company', typeLabel: 'Company', icon: 'Building', id: c.id,
        title: c.name, subtitle: [c.code, c.status === 'active' ? null : 'Suspended', c.phone].filter(Boolean).join(' · '),
        link: `/platform/companies?open=${c.id}`,
      }));
    },
  },
  {
    type: 'theme',
    allowed: (ctx) => ctx.role === 'platform_owner',
    search: async (tx, _ctx, q, limit) => {
      const rows = await tx.theme.findMany({ where: containsAny(q.text, ['key', 'name']), take: limit, orderBy: { sort: 'asc' } });
      return rows.map((t) => ({ type: 'theme', typeLabel: 'Theme', icon: 'Palette', id: t.id, title: t.name, subtitle: t.key, link: `/platform/themes?open=${t.id}` }));
    },
  },
];
