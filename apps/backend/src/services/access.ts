import { can, MODULES, MODULE_KEYS, permissionsFor, withCoreModules, type AccessInfo, type ModuleKey, type PermissionAction, type UserRole } from '@wfp/shared';
import type { Tx } from '../db/prisma';
import type { AuthCtx } from '../middleware/auth';
import { forbidden } from '../utils/errors';

/**
 * What the signed-in user may do: company modules switched on, and per active site the permission keys.
 * Super Administrators get every site with every key of the switched-on modules.
 * `switchedOff`: include sites that are switched off (only the Projects and Sites screen needs them).
 * Used by GET /auth/me (for the screens) and by every route that checks a permission (for the API).
 */
export async function loadAccess(tx: Tx, ctx: AuthCtx, opts: { switchedOff?: boolean } = {}): Promise<AccessInfo> {
  const company = ctx.tenantId ? await tx.company.findUnique({ where: { id: ctx.tenantId } }) : null;
  const enabledModules = company ? withCoreModules(company.enabledModules) : [...MODULE_KEYS];
  let sites: AccessInfo['sites'] = [];
  if (company) {
    const all = await tx.site.findMany({ where: { tenantId: company.id, ...(opts.switchedOff ? {} : { isActive: true }) }, orderBy: { code: 'asc' } });
    const allowed = permissionsFor(enabledModules) as string[];
    if (ctx.role === 'company_owner') {
      sites = all.map((b) => ({ id: b.id, code: b.code, name: b.name, permissions: allowed }));
    } else {
      const access = await tx.userSite.findMany({ where: { tenantId: company.id, userId: ctx.userId } });
      sites = all
        .map((b) => ({ b, a: access.find((x) => x.siteId === b.id) }))
        .filter((x) => x.a)
        .map(({ b, a }) => ({ id: b.id, code: b.code, name: b.name, permissions: a!.permissions.filter((p) => allowed.includes(p)) }));
    }
  }
  return { role: ctx.role as UserRole, enabledModules, sites };
}

export interface Member { id: string; name: string; role: UserRole; notificationsOff: string[]; access: AccessInfo }
/**
 * Every active user of the company with what they may do, worked out as loadAccess does it, in three queries.
 * For choosing who gets a notification. Only active sites count, as for the user.
 */
export async function everyonesAccess(tx: Tx, tenantId: string): Promise<Member[]> {
  const company = await tx.company.findUnique({ where: { id: tenantId } });
  if (!company) return [];
  const enabledModules = withCoreModules(company.enabledModules), allowed = permissionsFor(enabledModules) as string[];
  const sites = await tx.site.findMany({ where: { tenantId, isActive: true }, orderBy: { code: 'asc' } });
  const users = await tx.user.findMany({ where: { tenantId, isActive: true, role: { in: ['company_owner', 'user'] } } });
  const access = await tx.userSite.findMany({ where: { tenantId } });
  return users.map((u) => {
    const own = u.role === 'company_owner';
    const list = sites.flatMap((b) => {
      const a = own ? null : access.find((x) => x.userId === u.id && x.siteId === b.id);
      return own || a ? [{ id: b.id, code: b.code, name: b.name, permissions: own ? allowed : a!.permissions.filter((p) => allowed.includes(p)) }] : [];
    });
    return { id: u.id, name: u.name, role: u.role as UserRole, notificationsOff: u.notificationsOff, access: { role: u.role as UserRole, enabledModules, sites: list } };
  });
}

/** Ids of the sites where the user may do `action` in `module`. */
export const sitesWith = (a: AccessInfo, module: ModuleKey, action: PermissionAction) =>
  a.sites.filter((b) => can(a, module, action, b.id)).map((b) => b.id);

/** Throws 403 unless the user may do `action` in `module` (in `siteId` when given). */
export function assertCan(a: AccessInfo, module: ModuleKey, action: PermissionAction, siteId?: string) {
  if (can(a, module, action, siteId)) return;
  const name = MODULES.find((m) => m.key === module)?.name ?? module;
  if (action === 'change') throw forbidden(`You cannot change saved entries in ${name}. Ask your administrator to give you Change.`);
  if (action === 'delete') throw forbidden(`You cannot delete entries in ${name}. Ask your administrator to give you Delete.`);
  throw forbidden();
}

/** The sites of `siteIds` that belong to a project; all of them when no project is asked for. */
export async function inProject(tx: Tx, siteIds: string[], projectId?: string) {
  if (!projectId) return siteIds;
  const mine = new Set((await tx.site.findMany({ where: { projectId, id: { in: siteIds } }, select: { id: true } })).map((s) => s.id));
  return siteIds.filter((id) => mine.has(id));
}
