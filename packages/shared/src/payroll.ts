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
  source: 'hr' | 'correction';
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
