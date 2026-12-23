import { GETTING_READY, todayIn, type GettingReady, type GettingReadyKey } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { audit } from '../../services/audit';
import { getSettings, saveCompanySettings } from '../../services/settings';
import { listBackups } from '../backups/backups.service';

/**
 * "Getting ready" for the Super Administrator: each line ticks itself from the company's records (no marks by hand).
 * The lines and their wording are in packages/shared/src/getting-ready.ts.
 */
export async function gettingReady(tx: Tx, ctx: AuthCtx): Promise<GettingReady> {
  const tenantId = ctx.tenantId!;
  const settings = await getSettings(tx, tenantId);
  const today = new Date(`${todayIn(String(settings.timezone || 'Asia/Karachi'))}T00:00:00Z`);
  const yearStart = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
  const [company, projects, sites, openSites, otherUsers, employees, holidays, backups] = await Promise.all([
    tx.company.findUniqueOrThrow({ where: { id: tenantId } }),
    tx.project.count({ where: { tenantId } }),
    tx.site.count({ where: { tenantId, kind: 'site' } }),
    tx.site.findMany({
      where: { tenantId, kind: 'site', isActive: true },
      select: { people: { where: { role: 'timekeeper', OR: [{ toDate: null }, { toDate: { gte: today } }] }, select: { id: true } } },
    }),
    tx.user.count({ where: { tenantId, isActive: true, role: { not: 'company_owner' } } }),
    tx.employee.count({ where: { tenantId, OR: [{ leavingDate: null }, { leavingDate: { gte: today } }] } }),
    tx.publicHoliday.count({ where: { tenantId, toDate: { gte: yearStart } } }),
    listBackups(tenantId),
  ]);
  const done: Record<GettingReadyKey, boolean> = {
    profile: !!company.address?.trim() && !!company.phone?.trim(),
    projects: projects > 0,
    sites: sites > 0,
    timekeepers: openSites.length > 0 && openSites.every((s) => s.people.length > 0),
    users: otherUsers > 0,
    employees: employees > 0,
    holidays: holidays > 0,
    backup: backups.length > 0,
  };
  return {
    // A demo company is never going live: no list there.
    show: settings.showGettingReady !== false && !company.isDemo,
    items: GETTING_READY.map((i) => ({ key: i.key, label: i.label, help: i.help, to: i.to, done: done[i.key] })),
  };
}

/** Hides the list (or shows it again). The same switch is on the Company page. */
export async function showGettingReady(tx: Tx, ctx: AuthCtx, show: boolean) {
  const before = (await getSettings(tx, ctx.tenantId!)).showGettingReady !== false;
  if (before !== show) {
    await saveCompanySettings(tx, ctx.tenantId!, [{ key: 'showGettingReady', value: show }]);
    await audit(tx, ctx, { action: 'update', entity: 'company', recordId: ctx.tenantId!, before: { showGettingReady: before }, after: { showGettingReady: show } });
  }
  return gettingReady(tx, ctx);
}
