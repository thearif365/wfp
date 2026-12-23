/**
 * Reports. One registry used by the reports home page and the search box: every report of docs/REQUIREMENTS.md section 15.
 * Reports with their own page (/reports/...) filter by dates, project, site, category and person, and print and export; they need
 * Reports "View" at a site. The others are registers kept on their own page (page: true): the module named opens them.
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
  /** The module whose "View" opens it. */
  module: 'attendance' | 'leave' | 'medical' | 'employees' | 'payroll' | 'reports';
  /** Kept on another page (a register, payroll history): the reports home page links to it. */
  page?: boolean;
}

export type ReportKey = string;
const at = (key: string, path: string, label: string, icon: string, module: ReportDef['module'], about: string, keywords: string, page = true): ReportDef =>
  ({ key, path, label, icon, area: 'Attendance', range: true, module, about, keywords, page });
const pay = (key: string, path: string, label: string, icon: string, module: ReportDef['module'], about: string, keywords: string, page = true): ReportDef =>
  ({ key, path, label, icon, area: 'Payroll', range: true, module, about, keywords, page });
export const REPORTS: ReportDef[] = [
  at('daily-register', '/attendance/daily', 'Daily Attendance Register', 'CalendarCheck', 'attendance', 'One site\'s sheet for one day, ready to print.', 'daily attendance register sheet day'),
  at('monthly-register', '/attendance/history?view=month', 'Monthly Attendance Register', 'Table', 'attendance', 'A month for a site, a column for each day, with totals per person.', 'monthly attendance register month muster'),
  at('person-history', '/labor', 'Employee Attendance History', 'History', 'employees', 'Open a person, then the Attendance tab: every day, month by month.', 'employee person attendance history'),
  at('site-attendance', '/attendance/history', 'Site-Wise Attendance', 'ClipboardList', 'attendance', 'Every sheet by site and day: present, absent, who sent it and when.', 'site attendance sheets history'),
  at('absent', '/reports/absent', 'Absent Employees', 'CalendarOff', 'reports', 'Everyone marked absent, by day and site, with a count per person.', 'absent absence missing employees', false),
  at('leave-register', '/leave?tab=register', 'Leave Register', 'CalendarOff', 'leave', 'Leave taken per person: paid, unpaid and what is left.', 'leave register paid unpaid balance'),
  at('medical-register', '/medical-leave?tab=register', 'Medical Leave Register', 'Stethoscope', 'medical', 'Medical leave per person: paid and unpaid days, certificates.', 'medical sick leave register certificate'),
  at('overtime-register', '/reports/overtime', 'Overtime Register', 'ClockPlus', 'reports', 'Every day with overtime: hours, and whether it was approved, refused or still waits.', 'overtime register hours approved extra', false),
  at('pending', '/attendance/pending', 'Pending Attendance', 'Clock', 'attendance', 'Sheets not sent yet, late ones first, and whom to call.', 'pending attendance not submitted late overdue'),
  pay('wage-register', '/payroll/labor', 'Labor Wage Register', 'Wallet', 'payroll', 'Open a labor payroll (15 days by default), then Print: the wage register.', 'labor wage register 15 day fortnight'),
  pay('salary-register', '/payroll/staff', 'Monthly Staff Salary Register', 'Banknote', 'payroll', 'Open a staff payroll, then Print: the salary register.', 'staff salary register monthly'),
  pay('payslips', '/payroll/history', 'Individual Payslips', 'Receipt', 'payroll', 'Open a payroll, then Print: a slip for each person, in English or Urdu.', 'payslip wage slip salary slip'),
  pay('site-payroll', '/payroll/history?tab=sites&category=all', 'Site, Project and Consolidated Payroll', 'Building', 'payroll', 'Finalized payroll by site with project totals, labor and staff together; Excel for the accountant.', 'site wise project wise consolidated payroll summary accountant'),
  pay('overtime-pay', '/reports/overtime-pay', 'Overtime Payments', 'ClockPlus', 'reports', 'Overtime paid in finalized payroll: hours, rate and amount per person.', 'overtime payments paid', false),
  pay('deductions', '/reports/deductions', 'Salary Deductions', 'TrendingDown', 'reports', 'Every deduction in finalized payroll: absence, charges and one-off amounts.', 'salary deductions charges absence', false),
  pay('advance-recoveries', '/reports/advance-recoveries', 'Advance Recoveries', 'HandCoins', 'reports', 'Advances taken back in finalized payroll, per person and advance.', 'advance recovery loan recovered', false),
  pay('payroll-history', '/payroll/history', 'Payroll History', 'History', 'payroll', 'Every payroll with its state, period, people and amounts.', 'payroll history runs'),
  { key: 'daily-cost', path: '/reports/daily-cost', label: 'Daily Cost', icon: 'Coins', area: 'Management', range: true, module: 'reports',
    about: 'An estimate of what each day of attendance costs, per site and project. It is not payroll: finalized payroll is what was really paid.',
    keywords: 'daily manpower cost expense workforce estimate labor staff overtime' },
  { key: 'monthly-expenses', path: '/reports/monthly-expenses', label: 'Monthly Workforce Expenses', icon: 'ChartColumn', area: 'Management', range: true, module: 'reports',
    about: 'Finalized payroll month by month: labor, staff salaries, overtime and the company total.',
    keywords: 'monthly workforce expenses staff salary expenses total company payroll' },
  { key: 'site-comparison', path: '/reports/site-comparison', label: 'Site Comparison', icon: 'ChartColumn', area: 'Management', range: true, module: 'reports',
    about: 'What finalized payroll cost at each site and project, month by month, side by side.',
    keywords: 'site comparison project monthly expense workforce payroll cost compare' },
  { key: 'project-labor', path: '/reports/site-comparison?view=projects&figure=labor', label: 'Project-Wise Labor Cost', icon: 'HardHat', area: 'Management', range: true, module: 'reports', page: true,
    about: 'Labor cost of each project, month by month, from finalized payroll.', keywords: 'project wise labor cost' },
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
