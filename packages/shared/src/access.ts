import { MODULE_KEYS, moduleKeys, type ModuleKey, type PermissionAction, type PermissionKey } from './modules';
import type { UserRole } from './roles';

/** What the signed-in user may do, as returned by GET /auth/me. */
export interface AccessInfo {
  role: UserRole;
  enabledModules: string[];
  /** Sites the user works in, each with its permission keys. Super Administrators get every site with every key. */
  sites: { id: string; code: string; name: string; permissions: string[] }[];
}

/** GET /auth/me: everything the app needs after sign-in. */
export interface Me extends AccessInfo {
  user: { id: string; loginId: string; name: string; role: UserRole; themeKey: string | null; screenSize: string; favorites: string[]; createMenu: string[] };
  company: { id: string; code: string; name: string; isDemo: boolean } | null;
  settings: Record<string, string | number | boolean>;
  /** Phone code at sign-in: on for this person, asked for by the company, unused recovery codes. */
  phoneCode?: { on: boolean; required: boolean; recoveryLeft: number };
  theme: { key: string; name: string; tokens: Record<string, string> };
}

/**
 * Rights that are not a module level, given per site like module rights. `module` = only when that module is on.
 * Approving is always a right of its own: adding or changing something never includes approving it.
 * Whether a person may approve their OWN work is a business rule (Phase 3), not a right.
 */
export const EXTRA_RIGHTS = [
  { key: 'entry.backdate', name: 'Back-dating', about: 'Enter or change records dated before today', icon: 'History' },
  { key: 'wages.view', name: 'See wages', about: 'See daily wages and salaries', icon: 'Banknote', module: 'employees' },
  { key: 'wages.change', name: 'Change wages', about: 'Set and revise daily wages and salaries', icon: 'Banknote', module: 'employees' },
  { key: 'documents.view', name: 'See documents', about: 'See employee documents, such as CNIC copies. Adding them also needs Change in Employees', icon: 'Folder', module: 'employees' },
  { key: 'transfer.approve', name: 'Approve transfers', about: 'Approve moving an employee to another site', icon: 'ArrowRightLeft', module: 'employees' },
  { key: 'attendance.approve', name: 'Approve attendance', about: 'Approve corrections and overtime, and reopen a locked day', icon: 'CalendarCheck', module: 'attendance' },
  { key: 'leave.approve', name: 'Approve leave', about: 'Approve or refuse leave requests', icon: 'CalendarOff', module: 'leave' },
  { key: 'medical.approve', name: 'Approve medical leave', about: 'Decide medical leave notifications', icon: 'Stethoscope', module: 'medical' },
  { key: 'payroll.approve', name: 'Approve payroll', about: 'Approve, finalize and reverse payroll', icon: 'ClipboardCheck', module: 'payroll' },
  { key: 'payroll.pay', name: 'Mark payroll paid', about: 'Record that a finalized payroll was paid', icon: 'HandCoins', module: 'payroll' },
  { key: 'rules.change', name: 'Change HR rules', about: 'Change HR and payroll settings', icon: 'Settings' },
  { key: 'rules.approve', name: 'Approve rule changes', about: 'Approve changes of the HR rules, where the company asks for approval', icon: 'ClipboardCheck' },
] as const satisfies readonly { key: string; name: string; about: string; icon: string; module?: ModuleKey }[];
export const EXTRA_PERMISSIONS = EXTRA_RIGHTS.map((r) => r.key);
export type ExtraPermission = (typeof EXTRA_RIGHTS)[number]['key'];

/** Extra rights that apply with these modules switched on. */
export const extraRightsFor = (enabledModules: string[]) =>
  EXTRA_RIGHTS.filter((r) => !('module' in r) || enabledModules.includes(r.module));

/** All permission keys of the modules a company has switched on, plus the extra rights. */
export function permissionsFor(enabledModules: string[]): (PermissionKey | ExtraPermission)[] {
  return [...MODULE_KEYS.filter((m) => enabledModules.includes(m)).flatMap(moduleKeys), ...extraRightsFor(enabledModules).map((r) => r.key)];
}

/** Does this user have an extra right in the site (any site without siteId)? Super Administrators always. */
export function hasRight(a: AccessInfo, key: ExtraPermission, siteId?: string): boolean {
  if (a.role === 'platform_owner') return false;
  if (a.role === 'company_owner') return !siteId || a.sites.some((b) => b.id === siteId);
  return a.sites.some((b) => (!siteId || b.id === siteId) && b.permissions.includes(key));
}

/**
 * Access level per module on the Users screen: a ladder, each step including the ones before.
 * Stored as the keys of every step (e.g. "change" = view + edit + change).
 */
export const ACCESS_LEVELS = ['none', 'view', 'edit', 'change', 'delete'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];
export const ACCESS_LEVEL_LABELS: Record<AccessLevel, string> = { none: '–', view: 'View', edit: 'Add', change: 'Change', delete: 'Delete' };

/** The keys a level gives in a module ("delete" on Reports is just view). */
export function levelKeys(m: ModuleKey, level: AccessLevel): PermissionKey[] {
  const steps = ACCESS_LEVELS.slice(1, ACCESS_LEVELS.indexOf(level) + 1);
  const own = moduleKeys(m);
  return steps.map((s) => `${m}.${s}` as PermissionKey).filter((k) => own.includes(k));
}

/** The highest level in a module that a list of keys gives. */
export function levelOf(m: ModuleKey, keys: string[]): AccessLevel {
  for (const l of [...ACCESS_LEVELS].reverse()) if (l !== 'none' && keys.includes(`${m}.${l}`)) return l;
  return 'none';
}

/** Ready-made roles to start a user from on the Users screen (any tick can then change). */
export const ROLE_TEMPLATES = [
  {
    key: 'hr-manager', name: 'HR Manager', about: 'Employees, attendance, leave and payroll, with every approval and the HR rules.',
    levels: { projects: 'change', employees: 'delete', attendance: 'delete', leave: 'delete', medical: 'delete', payroll: 'delete', reports: 'view' },
    rights: ['entry.backdate', 'wages.view', 'wages.change', 'documents.view', 'transfer.approve', 'attendance.approve', 'leave.approve', 'medical.approve', 'payroll.approve', 'payroll.pay', 'rules.change', 'rules.approve'],
  },
  {
    key: 'hr-officer', name: 'HR Officer', about: 'Day-to-day HR work: employees, corrections, leave, and preparing payroll. Does not approve payroll or change rules.',
    levels: { projects: 'view', employees: 'change', attendance: 'change', leave: 'change', medical: 'change', payroll: 'change', reports: 'view' },
    rights: ['entry.backdate', 'wages.view', 'documents.view', 'attendance.approve', 'leave.approve', 'medical.approve'],
  },
  {
    key: 'timekeeper', name: 'Timekeeper', about: 'Daily attendance and medical leave notices for their own sites. Does not see wages; cannot approve anything.',
    levels: { employees: 'view', attendance: 'edit', medical: 'edit' }, rights: [],
  },
  {
    key: 'management', name: 'Management', about: 'Sees everything and changes nothing.',
    levels: { projects: 'view', employees: 'view', attendance: 'view', leave: 'view', medical: 'view', payroll: 'view', reports: 'view' }, rights: ['wages.view'],
  },
] as const satisfies readonly { key: string; name: string; about: string; levels: Partial<Record<ModuleKey, AccessLevel>>; rights: readonly ExtraPermission[] }[];

/** The keys a role gives in one site, for the modules the company has switched on. */
export function rolePermissions(roleKey: string, enabledModules: string[]): string[] {
  const t = ROLE_TEMPLATES.find((r) => r.key === roleKey);
  if (!t) return [];
  const allowed = new Set<string>(permissionsFor(enabledModules));
  const levels = t.levels as Partial<Record<ModuleKey, AccessLevel>>;
  const keys = MODULE_KEYS.flatMap((m) => levelKeys(m, levels[m] ?? 'none'));
  return [...keys, ...t.rights].filter((k) => allowed.has(k));
}

/**
 * May this user do `action` in `module`? With siteId: in that site; without: in at least one site.
 * "edit" includes "view". A module the company has switched off is never allowed.
 */
export function can(a: AccessInfo, module: ModuleKey, action: PermissionAction = 'view', siteId?: string): boolean {
  if (a.role === 'platform_owner') return false; // the platform owner does not work inside companies
  if (!a.enabledModules.includes(module)) return false;
  // Super Administrators may do everything, but only in their own company's (active) sites.
  if (a.role === 'company_owner') return !siteId || a.sites.some((b) => b.id === siteId);
  // Seeing a module comes with any key of it; add, change and delete each need their own key.
  const keys = action === 'view' ? moduleKeys(module) as string[] : [`${module}.${action}`];
  return a.sites.some((b) => (!siteId || b.id === siteId) && b.permissions.some((p) => keys.includes(p)));
}
