import type { EmployeeCategory } from './employees';

/**
 * The daily workforce cost: an ESTIMATE from attendance, for management (docs/REQUIREMENTS.md section 13). Each day costs what payroll
 * would pay for it (rule cost.days), with approved overtime (rule cost.overtime), counted at the site worked that day. It is never added
 * to payroll totals: finalized payroll is what was really paid.
 */
export interface CostRow {
  date: string;
  site: { id: string; code: string; name: string };
  /** Null for a site without a project (the head office). */
  project: { id: string; code: string; name: string } | null;
  category: EmployeeCategory;
  /** People marked present, on a half day, absent, or on leave or medical leave that day. */
  present: number; half: number; absent: number; leave: number;
  overtimeHours: number;
  /** Pay for the day, overtime pay, and the two together. */
  basic: number; overtime: number; cost: number;
}
export interface DailyCost { from: string; to: string; rows: CostRow[] }
/** The longest range the daily cost is worked out for at once. */
export const COST_MAX_DAYS = 92;
