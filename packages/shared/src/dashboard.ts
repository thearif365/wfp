import type { PendingState } from './attendance';

/**
 * The HR dashboard on Home (Phase 9, docs/REQUIREMENTS.md section 14): one day at the sites the reader may see in Reports.
 * Today's cost is an ESTIMATE (see cost.ts); payroll figures come only from payroll runs, never from estimates.
 */
export interface DashboardSheet {
  /** done = submitted; none = nobody to mark or not expected that day; else what is missing (see PendingRow). */
  state: 'done' | 'none' | PendingState;
  overdue: boolean;
}
export interface DashboardSite {
  id: string; code: string; name: string; kind: 'head_office' | 'site';
  project: { id: string; name: string } | null;
  timekeepers: string[];
  manpower: { labor: number; staff: number };
  present: { labor: number; staff: number };
  absent: number; leave: number;
  sheets: { labor: DashboardSheet; staff: DashboardSheet };
  /** Estimated cost of the day. */
  cost: number;
  /** What waits: corrections, overtime and medical leave to decide, and days of the last week whose sheet is overdue. */
  issues: { corrections: number; overtime: number; medical: number; overdue: number };
}
/** A payroll of one pay period, summed over the runs the reader may see (reversed runs left out). */
export interface DashboardPayroll { from: string; to: string; runs: number; done: number; people: number; net: number }
export interface HrDashboard {
  date: string;
  counts: {
    projects: number; sites: number; labor: number; staff: number; present: number; absent: number; leave: number;
    sheetsDue: number; sheetsOverdue: number; corrections: number; overtime: number; medical: number; payrollWaiting: number;
  };
  /** The estimate for the day, and for the month up to it. labor and staff are pay without overtime: labor + staff + overtime = total. */
  cost: { labor: number; staff: number; overtime: number; total: number; monthOvertime: number; monthTotal: number };
  /** Null without Payroll "View" at any site. */
  payroll: { labor: DashboardPayroll | null; staff: DashboardPayroll | null; payable: number; paidThisMonth: number } | null;
  sites: DashboardSite[];
}

/**
 * Site comparison (Phase 9, Management): finalized payroll per site and month, by the month the pay period ends.
 * labor and staff are what the payroll cost: gross pay less deductions (advances recovered still count: they were paid out before).
 * overtime is part of them, shown on its own. Never an estimate.
 */
export interface MonthSum { labor: number; staff: number; overtime: number; cost: number }
export interface ComparisonRow {
  project: { id: string; code: string; name: string } | null;
  site: { id: string; code: string; name: string; kind: 'head_office' | 'site' };
  /** One per month of SiteComparison.months. */
  months: MonthSum[];
  total: MonthSum;
}
export interface SiteComparison { from: string; to: string; months: string[]; rows: ComparisonRow[]; totals: MonthSum[]; total: MonthSum }
export const COMPARE_MAX_MONTHS = 24;
/** The months from one YYYY-MM to another, both included. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number) as [number, number];
  const [ty, tm] = to.split('-').map(Number) as [number, number];
  while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m += 1; if (m > 12) { m = 1; y += 1; } }
  return out;
}
