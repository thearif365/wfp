import { can } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { loadAccess } from '../../services/access';
import type { SearchProvider } from '../../services/search';
import { listProjects, listSites } from './projects.service';

const inCompany = (ctx: AuthCtx) => ctx.role !== 'platform_owner';
const maySee = async (tx: Tx, ctx: AuthCtx) => can(await loadAccess(tx, ctx, { switchedOff: true }), 'projects');

/** Projects (code, name) and sites (code, name, location), only those the person may see. */
export const projectsSearch: SearchProvider[] = [
  {
    type: 'project',
    allowed: inCompany,
    search: async (tx, ctx, q, limit) => (await maySee(tx, ctx) ? await listProjects(tx, ctx, q.text) : []).slice(0, limit).map((p) => ({
      type: 'project', typeLabel: 'Project', icon: 'HardHat', id: p.id, title: p.name, subtitle: `${p.code} · ${p.status.name}`, link: `/projects?open=${p.id}`,
    })),
  },
  {
    type: 'site',
    allowed: inCompany,
    search: async (tx, ctx, q, limit) => (await maySee(tx, ctx) ? await listSites(tx, ctx, q.text) : []).slice(0, limit).map((s) => ({
      type: 'site', typeLabel: 'Site', icon: 'MapPin', id: s.id, title: s.name,
      subtitle: [s.code, s.isActive ? null : 'Switched off', s.address].filter(Boolean).join(' · '), link: `/projects?site=${s.id}`,
    })),
  },
];
