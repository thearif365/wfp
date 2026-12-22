import type { EmployeeCategory } from './employees';
import { fromCents, toCents } from './money';

/**
 * Pay items, advances and one-off amounts: what payroll adds to or takes from the pay besides days and overtime (Phase 7).
 * The sums here are pure, in whole cents, so they can be tested without a database.
 */

export type PayItemKind = 'allowance' | 'deduction';
export type PayBasis = 'day' | 'period';
export const PAY_BASIS: Record<PayBasis, string> = { day: 'For every day paid', period: 'Once a pay period' };

/** One allowance or deduction of a person, from a date (to a date). */
export interface PayItemRow {
  id: string;
  item: { id: string; code: string; name: string; kind: PayItemKind };
  basis: PayBasis; amount: number;
  from: string; to: string | null;
  note: string | null; setBy: string; createdAt: string;
}
export interface PersonPayItems { rows: PayItemRow[]; mayChange: boolean }

export type AdvanceHow = 'amount' | 'all' | 'parts';
export const ADVANCE_HOW: Record<AdvanceHow, string> = { amount: 'An amount each payroll', all: 'All at the next payroll', parts: 'In equal parts' };
export type AdvanceState = 'open' | 'recovered' | 'cancelled';
export const ADVANCE_STATES = ['open', 'recovered', 'cancelled'] as const;

export interface AdvanceRecoveryRow { id: string; date: string; amount: number; kind: 'payroll' | 'cash'; note: string | null; madeBy: string }
export interface AdvanceRow {
  id: string; number: string;
  employee: { id: string; number: string; name: string; category: EmployeeCategory };
  site: { id: string; name: string };
  givenOn: string; amount: number;
  how: AdvanceHow; perPayroll: number | null; parts: number | null;
  /** Payrolls whose period ends before this day do not recover it. */ startsOn: string;
  reason: string; paymentMethod: { id: string; name: string } | null;
  state: AdvanceState; recovered: number; left: number;
  /** What the next payroll takes, before the limit of payroll.advances. */ next: number;
  recoveries: AdvanceRecoveryRow[];
  givenBy: string; createdAt: string; cancelledBy: string | null; cancelReason: string | null;
  mayRepay: boolean; mayCancel: boolean;
}
export interface AdvancePage { page: number; pageSize: number; total: number; rows: AdvanceRow[]; totals: { amount: number; recovered: number; left: number } }

/** A one-off amount for the payroll of a date. */
export interface PayAdjustmentRow {
  id: string;
  employee: { id: string; number: string; name: string; category: EmployeeCategory };
  item: { id: string; name: string } | null;
  kind: 'earning' | 'deduction'; amount: number; forDate: string; reason: string;
  source: 'hr' | 'correction' | 'reversal';
  /** A payroll has taken it. */ used: boolean;
  madeBy: string; createdAt: string;
  mayRemove: boolean;
}

/**
 * What a payroll takes for one advance, before the limit of payroll.advances: a fixed amount, everything, or one equal part
 * (the last part takes what is left, so the parts add up to the amount exactly). Never more than what is left.
 */
export function advanceDue(a: { amount: number; how: AdvanceHow; perPayroll: number | null; parts: number | null }, recovered: number): number {
  const total = toCents(a.amount), left = total - toCents(recovered);
  if (left <= 0) return 0;
  const want = a.how === 'all' ? left : a.how === 'amount' ? toCents(a.perPayroll ?? 0) : Math.floor(total / Math.max(1, a.parts ?? 1));
  // An equal part that would leave less than one part over takes the rest with it.
  const take = a.how === 'parts' && left - want < want ? left : want;
  return fromCents(Math.min(take, left));
}

/**
 * Shares the most that may be taken for advances this payroll (payroll.advances: a percent of the net pay) between the advances
 * that are due, oldest first. Returns what each one gets, in the same order. What is not taken stays owing.
 */
export function shareAdvances(due: number[], net: number, percent: number): number[] {
  let room = Math.max(0, Math.floor(toCents(net) * percent / 100));
  return due.map((d) => { const take = Math.min(toCents(d), room); room -= take; return fromCents(take); });
}

// ---- Payroll runs ----

export type RunScope = 'site' | 'project' | 'company';
export const RUN_STATUSES = ['calculated', 'review', 'pending', 'approved', 'finalized', 'paid', 'reversed'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
export const RUN_WORDS: Record<RunStatus, { text: string; tone: 'ok' | 'warn' | 'neutral' | 'danger' }> = {
  calculated: { text: 'Calculated', tone: 'neutral' }, review: { text: 'Under review', tone: 'warn' }, pending: { text: 'Waiting for approval', tone: 'warn' },
  approved: { text: 'Approved', tone: 'ok' }, finalized: { text: 'Finalized', tone: 'ok' }, paid: { text: 'Paid', tone: 'ok' }, reversed: { text: 'Reversed', tone: 'danger' },
};

/** What a run shows to look at. `missing`, `draft` and `noWage` hold it up; `elsewhere` = the person is in another payroll for these days. */
export interface RunProblem { kind: 'missing' | 'draft' | 'noWage' | 'overtime' | 'short' | 'holidayMark' | 'elsewhere'; employeeId?: string; name?: string; date?: string; text: string }

export interface RunTotals { people: number; gross: number; deductions: number; advances: number; net: number }
export interface PayrollRunRow extends RunTotals {
  id: string; number: string; category: EmployeeCategory; from: string; to: string; scope: RunScope;
  place: { id: string; name: string } | null; status: RunStatus;
  /** Problems that hold it up. */ blocking: number;
  calculatedAt: string; calculatedBy: string;
}
export interface PayrollRunPage { page: number; pageSize: number; total: number; rows: PayrollRunRow[] }

export interface PayrollItemRow {
  id: string; employee: { id: string; number: string; name: string }; designation: string; site: string;
  daysPaid: number; overtimeHours: number; basic: number; overtime: number; allowances: number;
  gross: number; deductions: number; advances: number; rounding: number; net: number; short: number; problems: number;
  /** Marked paid (a day), and by whom. */ paidOn: string | null; paidBy: string | null;
  /** Wage slip number, given at finalize. */ slipNumber: string | null;
}
export interface PayrollRunDetail extends PayrollRunRow {
  problems: RunProblem[]; items: PayrollItemRow[];
  steps: RunStep[];
  /** payroll.steps for this period: review = submit, then approve; approve = approved at once. */ stepRule: 'review' | 'approve';
  /** Today's attendance, wages or rules give other figures: calculate it again (only looked at before finalize). */ outOfDate: boolean;
  /** What the reader may do now. */ may: { submit: boolean; sendBack: boolean; approve: boolean; unapprove: boolean; finalize: boolean; pay: boolean; reverse: boolean };
  /** The reader prepared it and own.payroll says someone else must approve it. */ needsOther: boolean;
  reverseReason: string | null;
  mayCalculate: boolean; mayDelete: boolean;
}

export interface PayrollLineRow { kind: 'earning' | 'deduction' | 'advance' | 'rounding'; code: string; label: string; quantity: number | null; rate: number | null; amount: number }
export interface PayrollDayRow {
  date: string; site: string; dayKind: 'work' | 'weekly' | 'public'; holiday: string | null; state: 'submitted' | 'draft' | 'left' | 'missing' | 'none';
  code: string | null; hours: number; overtime: number; wage: number | null; part: number; pay: number; overtimePay: number; note: string | null;
}
export interface PayrollItemDetail extends PayrollItemRow { run: { id: string; number: string; from: string; to: string }; lines: PayrollLineRow[]; days: PayrollDayRow[]; itemProblems: RunProblem[] }

export type RunStepKind = 'submit' | 'return' | 'approve' | 'unapprove' | 'finalize' | 'paid' | 'unpaid' | 'reverse';
export interface RunStep { step: RunStepKind; by: string; at: string; note?: string | null }
export const RUN_STEP_WORDS: Record<RunStepKind, string> = {
  submit: 'Sent for approval', return: 'Sent back', approve: 'Approved', unapprove: 'Approval taken back', finalize: 'Finalized',
  paid: 'Marked paid', unpaid: 'Paid mark taken off', reverse: 'Reversed',
};

/** Everything the wage register, the wage slips and the payment register print. */
export interface PayrollPrintItem extends PayrollItemRow {
  fatherName: string | null; cnic: string | null; active: boolean;
  lines: PayrollLineRow[];
  /** How the worker is paid; null when the reader may not see wages at the worker's site. */
  payment: { method: string | null; bank: string | null; title: string | null; account: string | null } | null;
}
export interface PayrollPrint {
  run: PayrollRunRow & { approvedBy: string | null; approvedAt: string | null; finalizedAt: string | null; reverseReason: string | null };
  items: PayrollPrintItem[];
}

/** One site's share of finalized payroll in a time: days at the site worked, the rest at the site that paid the worker. */
export interface PayrollSiteSum {
  /** Null for a site without a project (the head office). */ project: { id: string; code: string; name: string } | null; site: { id: string; code: string; name: string };
  /** Labor or staff: with both asked for, a site has a row for each. */ category: EmployeeCategory;
  people: number; days: number; overtimeHours: number;
  basic: number; overtime: number; allowances: number; gross: number; deductions: number; advances: number; rounding: number; net: number;
}
export interface PayrollSummary { from: string; to: string; runs: number; rows: PayrollSiteSum[] }

/** Earning line codes that make up basic pay: the days of labor, the salary of staff. */
export const BASIC_CODES = ['days', 'holidays', 'leave', 'medical', 'holidayWork', 'salary'];
/** The page of a payroll: Labor Payroll or Staff Payroll. */
export const payrollLink = (category: string, id: string) => `/payroll/${category === 'staff' ? 'staff' : 'labor'}/${id}`;
