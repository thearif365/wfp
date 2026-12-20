import { NAV_GROUPS, can, type Me, type ModuleKey, type NavGroupKey, type PermissionAction } from '@wfp/shared';

/**
 * The Create menu: every kind of new entry, grouped like the menu. Each action opens the page ready to enter
 * (a form page, or a list page with ?add=1 which opens its Add form). Shown only to people who may make it.
 */
export interface CreateAction {
  key: string;
  label: string;
  to: string;
  icon: string;
  group: NavGroupKey;
  /** Needs edit (or `action`) on this module in at least one site. */
  module?: ModuleKey;
  action?: PermissionAction;
  /** Only for these roles (setup and platform entries). */
  roles?: Me['role'][];
}

// Each phase adds its own (with `module`) once the page it opens works.
export const CREATE_ACTIONS: CreateAction[] = [
  { key: 'worker', label: 'Worker', to: '/employees/labor?add=1', icon: 'Hammer', group: 'workforce', module: 'employees' },
  { key: 'staff', label: 'Staff member', to: '/employees/staff?add=1', icon: 'IdCard', group: 'workforce', module: 'employees' },
  { key: 'transfer', label: 'Site transfer', to: '/employees/transfers?add=1', icon: 'ArrowRightLeft', group: 'workforce', module: 'employees', action: 'change' },
  { key: 'project', label: 'Project', to: '/projects?add=1', icon: 'HardHat', group: 'workforce', module: 'projects' },
  { key: 'site', label: 'Site', to: '/projects?add=site', icon: 'MapPin', group: 'workforce', module: 'projects' },
  { key: 'attendance', label: 'Daily attendance', to: '/attendance/daily', icon: 'CalendarCheck', group: 'time', module: 'attendance' },
  { key: 'user', label: 'User', to: '/users?add=1', icon: 'Users', group: 'setup', roles: ['company_owner'] },
  { key: 'backup', label: 'Backup', to: '/backups', icon: 'DatabaseBackup', group: 'setup', roles: ['company_owner'] },

  { key: 'company', label: 'Company', to: '/platform/companies?add=1', icon: 'Building', group: 'platform', roles: ['platform_owner'] },
  { key: 'theme', label: 'Theme', to: '/platform/themes?add=1', icon: 'Palette', group: 'platform', roles: ['platform_owner'] },
];

/** Every action this person may use. */
export function allowedActions(me: Me): CreateAction[] {
  return CREATE_ACTIONS.filter((a) => {
    if (a.roles && !a.roles.includes(me.role)) return false;
    if (!a.roles && me.role === 'platform_owner') return false;
    if (a.module && !can(me, a.module, a.action ?? 'edit')) return false;
    return true;
  });
}

/** The actions shown, in columns by menu group. `chosen` empty = all allowed (nobody has picked yet). */
export function createColumns(me: Me, chosen: string[]) {
  const allowed = allowedActions(me);
  const picked = chosen.length ? allowed.filter((a) => chosen.includes(a.key)) : allowed;
  // If nothing picked is allowed any more (permissions changed), show everything rather than an empty menu.
  const shown = picked.length ? picked : allowed;
  return NAV_GROUPS.map((g) => ({ key: g.key, label: g.label, actions: shown.filter((a) => a.group === g.key) })).filter((c) => c.actions.length);
}
