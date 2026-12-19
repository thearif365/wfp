import { ROLE_LABELS, type UserRole } from '@wfp/shared';
import type { SearchProvider } from '../../services/search';
import { containsAny } from '../../utils/where';

/** Super Administrator: sites (code, name, phone, address) and users (User ID, name). */
export const companySearch: SearchProvider[] = [
  {
    type: 'site',
    allowed: (ctx) => ctx.role === 'company_owner',
    search: async (tx, _ctx, q, limit) => {
      const rows = await tx.site.findMany({ where: containsAny(q.text, ['code', 'name', 'phone', 'address']), take: limit, orderBy: { code: 'asc' } });
      return rows.map((b) => ({
        type: 'site', typeLabel: 'Site', icon: 'MapPin', id: b.id,
        title: b.name, subtitle: [b.code, b.isActive ? null : 'Switched off', b.phone].filter(Boolean).join(' · '),
        link: `/sites?open=${b.id}`,
      }));
    },
  },
  {
    type: 'user',
    allowed: (ctx) => ctx.role === 'company_owner',
    search: async (tx, ctx, q, limit) => {
      // membership-scope: this company's users only.
      const rows = await tx.user.findMany({ where: { tenantId: ctx.tenantId!, ...containsAny(q.text, ['loginId', 'name']) }, take: limit, orderBy: { name: 'asc' } });
      return rows.map((u) => ({
        type: 'user', typeLabel: 'User', icon: 'UserRound', id: u.id,
        title: u.name, subtitle: [u.loginId, ROLE_LABELS[u.role as UserRole], u.isActive ? null : 'Switched off'].filter(Boolean).join(' · '),
        link: `/users?open=${u.id}`,
      }));
    },
  },
];
