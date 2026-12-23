/**
 * The modules of the system. The platform owner switches them on or off per company
 * (companies.enabled_modules); the Super Administrator gives users access per site.
 * Each module has permission keys: `<module>.view`, `.edit` (add), `.change`, `.delete`.
 *
 * `group` places the module in a menu section (NAV_GROUPS) and `icon` names its menu icon
 * (a lucide icon name, mapped in apps/web/src/components/Icon.tsx). A NEW MODULE MUST SET BOTH.
 * `phase` is the phase of docs/PHASES.md that builds it; until then its pages say "not ready yet".
 */
export const NAV_GROUPS = [
  { key: 'workforce', label: 'Workforce' },
  { key: 'time', label: 'Attendance & Leave' },
  { key: 'payroll', label: 'Payroll' },
  { key: 'reports', label: 'Reports' },
  { key: 'setup', label: 'Setup' },
  { key: 'platform', label: 'Platform' },
] as const;
export type NavGroupKey = (typeof NAV_GROUPS)[number]['key'];

/**
 * A module with `pages` shows each page as its own menu item (in the module's group).
 * `need`: the permission level the page requires ("edit" pages are hidden from view-only users).
 * A module without pages shows one item at `/<key>`.
 */
export interface ModulePage {
  path: string; label: string; icon: string; need: 'view' | 'edit'; keywords?: string;
  /** Needs this extra right (access.ts) in at least one site. */
  right?: string;
  /** Shown only when a company setting has this value. */
  when?: { setting: string; is: string };
  /** Belongs to a later phase than its module (Staff Payroll in Payroll): the menu shows that phase until BUILT_PHASE reaches it. */
  phase?: number;
  /** Finished before the rest of its phase: no "P4" note in the menu. Remove it when BUILT_PHASE reaches the phase. */
  built?: boolean;
}

export const MODULES = [
  {
    key: 'projects', name: 'Projects and Sites', phase: 1, group: 'workforce', icon: 'HardHat',
    pages: [{ path: '/projects', label: 'Projects and Sites', icon: 'HardHat', need: 'view', keywords: 'project site location head office construction manager supervisor timekeeper' }],
  },
  {
    key: 'employees', name: 'Employees', phase: 2, group: 'workforce', icon: 'IdCard',
    pages: [
      { path: '/employees/labor', label: 'Labor', icon: 'Hammer', need: 'view', keywords: 'worker daily wage employee cnic' },
      { path: '/employees/staff', label: 'Staff', icon: 'IdCard', need: 'view', keywords: 'employee monthly salary cnic' },
      { path: '/employees/transfers', label: 'Site Transfers', icon: 'ArrowRightLeft', need: 'view', keywords: 'approve move employee site transfer' },
    ],
  },
  {
    key: 'attendance', name: 'Attendance', phase: 4, group: 'time', icon: 'CalendarCheck',
    pages: [
      { path: '/attendance/daily', label: 'Daily Attendance', icon: 'CalendarCheck', need: 'edit', keywords: 'register present absent overtime mark' },
      { path: '/attendance/history', label: 'Attendance History', icon: 'History', need: 'view', keywords: 'register past days frozen locked month sheet' },
      { path: '/attendance/pending', label: 'Pending Submissions', icon: 'Clock', need: 'view', keywords: 'missing late not submitted overdue' },
      { path: '/attendance/corrections', label: 'Corrections', icon: 'ClipboardPen', need: 'view', keywords: 'correct change locked frozen request wrong' },
      { path: '/attendance/overtime', label: 'Overtime Approval', icon: 'ClockPlus', need: 'view', right: 'attendance.approve', keywords: 'overtime extra hours approve refuse' },
    ],
  },
  {
    key: 'leave', name: 'Leave', phase: 6, group: 'time', icon: 'CalendarOff',
    pages: [{ path: '/leave', label: 'Leave', icon: 'CalendarOff', need: 'view', keywords: 'paid leave balance request holiday unpaid' }],
  },
  {
    key: 'medical', name: 'Medical Leave', phase: 6, group: 'time', icon: 'Stethoscope',
    pages: [{ path: '/medical-leave', label: 'Medical Leave', icon: 'Stethoscope', need: 'view', keywords: 'sick ill certificate doctor' }],
  },
  {
    key: 'payroll', name: 'Payroll', phase: 7, group: 'payroll', icon: 'Wallet',
    pages: [
      { path: '/payroll/labor', label: 'Labor Payroll', icon: 'Wallet', need: 'view', keywords: 'wages wage register slip fortnight' },
      { path: '/payroll/staff', label: 'Staff Payroll', icon: 'Banknote', need: 'view', keywords: 'salary sheet payslip monthly', phase: 8 },
      { path: '/payroll/approval', label: 'Payroll Approval', icon: 'ClipboardCheck', need: 'view', keywords: 'approve finalize pending paid reverse' },
      { path: '/payroll/history', label: 'Payroll History', icon: 'History', need: 'view', keywords: 'past paid finalized payslips wage register slips summary site excel' },
      { path: '/payroll/advances', label: 'Advances', icon: 'HandCoins', need: 'view', keywords: 'loan advance recovery one-off amount' },
    ],
  },
  {
    key: 'reports', name: 'Reports', phase: 9, group: 'reports', icon: 'ChartColumn',
    pages: [
      { path: '/reports', label: 'Reports', icon: 'ChartColumn', need: 'view', keywords: 'register cost summary export print absent overtime deductions advances payslips', built: true },
      { path: '/reports/daily-cost', label: 'Daily Cost', icon: 'Coins', need: 'view', keywords: 'daily cost expense workforce manpower estimate', built: true },
      { path: '/reports/site-comparison', label: 'Site Comparison', icon: 'ChartColumn', need: 'view', keywords: 'site project monthly expense compare payroll cost', built: true },
      { path: '/reports/monthly-expenses', label: 'Monthly Expenses', icon: 'ChartColumn', need: 'view', keywords: 'monthly workforce expenses staff salary total company payroll', built: true },
    ],
  },
] as const satisfies readonly { key: string; name: string; phase: number; group: NavGroupKey; icon: string; pages?: readonly ModulePage[] }[];

/** The last phase whose pages are finished. Modules of later phases show "P4" etc. in the menu. RAISE IT WHEN A PHASE IS DONE. */
export const BUILT_PHASE: number = 8;

export type ModuleKey = (typeof MODULES)[number]['key'];
export const MODULE_KEYS = MODULES.map((m) => m.key) as ModuleKey[];

/** Part of every company: the platform owner cannot switch these off, because everything else hangs on them. */
export const CORE_MODULES: ModuleKey[] = ['projects'];
export const withCoreModules = (keys: string[]) => [...new Set([...CORE_MODULES, ...keys])];

/** Who runs a site (table site_people). */
export const SITE_PERSON_ROLES = ['manager', 'supervisor', 'timekeeper'] as const;
export type SitePersonRole = (typeof SITE_PERSON_ROLES)[number];
export const SITE_PERSON_LABELS: Record<SitePersonRole, string> = { manager: 'Project Manager', supervisor: 'Site Supervisor', timekeeper: 'Timekeeper' };

/**
 * view = see; edit = add new entries; change = change entries already saved; delete = delete them.
 * Modules with records (all but Reports) have all four; Reports has only view (and edit, unused).
 */
export type PermissionAction = 'view' | 'edit' | 'change' | 'delete';
export type PermissionKey = `${ModuleKey}.${PermissionAction}`;

/** Modules whose entries can be changed and deleted (each gets "change" and "delete"). */
export const RECORD_MODULES = MODULE_KEYS.filter((m) => m !== 'reports');

/** The permission keys of one module, e.g. "leave.view", "leave.edit", "leave.change", "leave.delete". */
export const moduleKeys = (m: ModuleKey): PermissionKey[] =>
  ((RECORD_MODULES as string[]).includes(m) ? ['view', 'edit', 'change', 'delete'] : ['view', 'edit']).map((a) => `${m}.${a}` as PermissionKey);

/** Every module permission key. */
export const PERMISSIONS: PermissionKey[] = MODULE_KEYS.flatMap(moduleKeys);

export const isModuleKey = (k: string): k is ModuleKey => (MODULE_KEYS as string[]).includes(k);
