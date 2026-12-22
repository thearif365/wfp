/**
 * Reports. One registry used by the menu, the search box and the reports home page.
 * Every report filters by dates (or one date), project, site, category and employee, and prints and exports.
 * Seeing a report needs `reports.view` in the site; the numbers come from the same records as the screens.
 * Add each report here when its page works.
 */
export interface ReportDef {
  key: string;
  path: string;
  label: string;
  icon: string;
  area: 'Attendance' | 'Payroll' | 'Management';
  /** true: from and to dates; false: one date. */
  range: boolean;
  about: string;
  keywords: string;
}

export type ReportKey = string;
export const REPORTS: ReportDef[] = [
  { key: 'daily-cost', path: '/reports/daily-cost', label: 'Daily Cost', icon: 'Coins', area: 'Management', range: true,
    about: 'An estimate of what each day of attendance costs, per site and project. It is not payroll: finalized payroll is what was really paid.',
    keywords: 'daily cost expense workforce manpower estimate labor staff overtime' },
  { key: 'site-comparison', path: '/reports/site-comparison', label: 'Site Comparison', icon: 'ChartColumn', area: 'Management', range: true,
    about: 'What finalized payroll cost at each site and project, month by month, side by side.',
    keywords: 'site comparison project monthly expense workforce payroll cost compare' },
];
export const reportDef = (key: string) => REPORTS.find((r) => r.key === key);

/**
 * One CSV cell. Quotes when needed and stops spreadsheet formulas: a cell starting with = + - @ or a tab is
 * prefixed with an apostrophe, except plain numbers (so -1500.00 stays a number).
 */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
