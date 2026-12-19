import { ROLE_LABELS, type UserRole } from '@wfp/shared';
import type { SearchProvider } from '../../services/search';
import { containsAny } from '../../utils/where';

/** Super Administrator: users (User ID, name). */
export const companySearch: SearchProvider[] = [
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
