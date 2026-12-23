import { BUILT_PHASE, MODULES, NAV_GROUPS, can, hasRight, settingDef, type ExtraPermission, type Me, type ModulePage, type NavGroupKey } from '@wfp/shared';
import type { Language } from './language';
import { maySeeRules } from './rules';
import { MENU_UR, SHELL_WORDS } from './words';

export interface NavItem { to: string; label: string; icon: string; note?: string; keywords?: string }
export interface NavGroup { key: string; label: string; items: NavItem[] }

const RULES_ITEMS: NavItem[] = [{ to: '/rules', label: 'HR and Payroll Rules', icon: 'Scale', keywords: 'settings policy policies overtime leave days salary divisor holidays working hours pay periods approval lock rounding medical' },
  { to: '/which-rule', label: 'Which Rule Applies?', icon: 'ListChecks', keywords: 'rule for a person employee day why value explain' },
  { to: '/holidays', label: 'Public Holidays', icon: 'Calendar', keywords: 'calendar eid gazetted days off vacation' },
  { to: '/attendance-statuses', label: 'Attendance Statuses', icon: 'ClipboardCheck', keywords: 'present absent half day leave marks urdu' }];

/**
 * The menu, grouped. Built from data: fixed setup pages per role + every module the user may view
 * (MODULES gives each module its group and icon). New modules appear in their group automatically.
 */
export function buildNav(me: Me): { home: NavItem; groups: NavGroup[] } {
  const items: Record<string, NavItem[]> = {};
  const add = (group: NavGroupKey, item: NavItem) => {
    if (Object.values(items).some((g) => g.some((x) => x.to === item.to))) return; // a page shared by modules appears once
    (items[group] ??= []).push(item);
  };

  if (me.role === 'platform_owner') {
    add('platform', { to: '/platform/companies', label: 'Companies', icon: 'Building', keywords: 'tenants clients' });
    add('platform', { to: '/platform/settings', label: 'Platform settings', icon: 'SlidersHorizontal', keywords: 'defaults currency modules' });
    add('platform', { to: '/platform/themes', label: 'Themes', icon: 'Palette', keywords: 'colours colors' });
    add('platform', { to: '/platform/audit', label: 'Audit log', icon: 'History', keywords: 'history changes who when log' });
    add('platform', { to: '/platform/backups', label: 'Backups', icon: 'DatabaseBackup', keywords: 'backup restore database pg_dump copy' });
  } else {
    for (const m of MODULES) {
      if (!can(me, m.key)) continue;
      const note = m.phase > BUILT_PHASE ? `P${m.phase}` : undefined;
      const pages = 'pages' in m ? (m.pages as readonly ModulePage[]) : undefined;
      if (pages) {
        for (const p of pages) {
          if (!can(me, m.key, p.need) || (p.right && !hasRight(me, p.right as ExtraPermission)) || !shown(me, p)) continue;
          const later = p.phase && p.phase > BUILT_PHASE ? `P${p.phase}` : undefined;
          add(m.group, { to: p.path, label: p.label, icon: p.icon, note: p.built ? undefined : later ?? note, keywords: p.keywords });
        }
      } else {
        add(m.group, { to: `/${m.key}`, label: m.name, icon: m.icon, note });
      }
    }
    // Business rule dashboardPlace = page: HR and management find their dashboard in the menu, not on Home.
    if (dashboardOf(me) && me.settings.dashboardPlace === 'page') (items.reports ??= []).unshift({ to: '/dashboard', label: 'Dashboard', icon: 'LayoutDashboard', keywords: 'today overview cost payroll sites' });
    if (me.role === 'company_owner') {
      add('setup', { to: '/settings', label: 'Settings', icon: 'SlidersHorizontal', keywords: 'setup configuration all settings' });
      for (const i of RULES_ITEMS) add('setup', i);
      add('setup', { to: '/company', label: 'Company', icon: 'Settings', keywords: 'profile settings financial year' });
      add('setup', { to: '/users', label: 'Users', icon: 'Users', keywords: 'people access permissions' });
      add('setup', { to: '/lists', label: 'Lists', icon: 'List', keywords: 'designations departments document types payment methods' });
      add('setup', { to: '/number-formats', label: 'Number formats', icon: 'FileText', keywords: 'document numbering prefix series payslip payroll' });
      add('setup', { to: '/audit', label: 'Audit log', icon: 'History', keywords: 'history changes who when log' });
      add('setup', { to: '/backups', label: 'Backups', icon: 'DatabaseBackup', keywords: 'backup restore download copy' });
    } else if (maySeeRules(me)) for (const i of RULES_ITEMS) add('setup', i);
  }

  return {
    home: { to: '/', label: 'Home', icon: 'House' },
    groups: NAV_GROUPS.filter((g) => items[g.key]?.length).map((g) => ({ key: g.key, label: g.label, items: items[g.key] })),
  };
}

/**
 * Which dashboard someone has: HR (Reports and approves attendance) or management (Reports, read only). Where it shows is the
 * business rule dashboardPlace: on Home, or on its own Dashboard page.
 */
export function dashboardOf(me: Me): 'hr' | 'boss' | null {
  if (me.role === 'platform_owner' || !can(me, 'reports')) return null;
  return hasRight(me, 'attendance.approve') ? 'hr' : 'boss';
}

/** A page tied to a company setting shows only when the setting has that value. */
const shown = (me: Me, p: ModulePage) => !p.when || String(me.settings[p.when.setting] ?? settingDef(p.when.setting)?.default) === p.when.is;

/** The menu in the language picked on this device: in Urdu, the pages that have an Urdu name (the timekeeper's pages and more). */
export const itemIn = (lang: Language, i: NavItem): NavItem => (lang === 'ur' && MENU_UR[i.to] ? { ...i, label: MENU_UR[i.to]! } : i);
export function navIn(lang: Language, nav: { home: NavItem; groups: NavGroup[] }) {
  if (lang === 'en') return nav;
  return {
    home: { ...nav.home, label: SHELL_WORDS.ur.home },
    groups: nav.groups.map((g) => ({ ...g, label: MENU_UR[g.key] ?? g.label, items: g.items.map((i) => itemIn(lang, i)) })),
  };
}

/** The menu split for the home page: pages that work now, and pages a later phase brings. */
export function splitByReady(groups: NavGroup[]) {
  const pick = (later: boolean) => groups.map((g) => ({ ...g, items: g.items.filter((i) => !!i.note === later) })).filter((g) => g.items.length);
  return { ready: pick(false), later: pick(true) };
}

/** Every page in the menu, for the search box's "Pages" section. */
export const allNavItems = (me: Me) => {
  const { home, groups } = buildNav(me);
  return [home, { to: '/profile', label: 'My profile', icon: 'UserRound', keywords: 'theme password' }, { to: '/help', label: 'User manual', icon: 'CircleHelp', keywords: 'help how to guide manual timekeeper guide hr guide go-live checklist' }, ...groups.flatMap((g) => g.items)];
};
