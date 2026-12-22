import { addDays, daysFrom } from './dates';
import type { EmployeeCategory } from './employees';
import type { PreviewDay } from './leave';
import type { RuleValue } from './rules';

/**
 * Medical leave: its own workflow, apart from ordinary leave.
 *  - A timekeeper reports it from the site (with a photo of the certificate when there is one), or HR records it.
 *  - HR comments, then approves or refuses. Approved, it writes the medical leave mark on the register for every day that counts.
 *  - medical.pay says which days are paid, within a limit per year (medical.year says which year) or per month.
 *  - medical.usesLeave says whether a day also takes a day of ordinary paid leave.
 */
export const MEDICAL_STATUSES = ['pending', 'approved', 'refused', 'cancelled'] as const;
export type MedicalStatus = (typeof MEDICAL_STATUSES)[number];

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** The same day of the month in year y, or the last day of that month (29 February). */
const onYear = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(Math.min(d, lastDay(y, m)))}`;

/**
 * The first day of the "year" a date falls in, as medical.year says: the calendar year, the financial year (starting in
 * `fiscalStart`, 1-12), or the year from the joining date.
 */
export function medicalYearStart(how: string, date: string, fiscalStart: number, joining: string): string {
  const y = Number(date.slice(0, 4));
  if (how === 'financial') {
    const m = Math.min(12, Math.max(1, Math.round(fiscalStart) || 1));
    return Number(date.slice(5, 7)) >= m ? `${y}-${pad(m)}-01` : `${y - 1}-${pad(m)}-01`;
  }
  if (how === 'joining') {
    const m = Number(joining.slice(5, 7)), d = Number(joining.slice(8, 10));
    const here = onYear(y, m, d);
    return date >= here ? here : onYear(y - 1, m, d);
  }
  return `${y}-01-01`;
}
/** The last day of the year that starts on `start`. */
export function medicalYearEnd(how: string, start: string, joining: string): string {
  const y = Number(start.slice(0, 4));
  return addDays(how === 'joining' ? onYear(y + 1, Number(joining.slice(5, 7)), Number(joining.slice(8, 10))) : `${y + 1}${start.slice(4)}`, -1);
}

/** One counted day of a medical leave, with the rules for that day. */
export interface MedicalDayIn {
  date: string;
  /** medical.pay */ pay: RuleValue;
  /** medical.usesLeave: no | yes | after */ usesLeave: string;
  /** The first and last day of the year (medical.year) the date is in. */ year: { from: string; to: string };
}
export interface MedicalDayOut { date: string; paid: boolean; usesLeave: boolean }

/**
 * Which counted days are paid, and which also use up ordinary paid leave. `paidBefore(from, to)` = paid days of medical leave
 * the person already has between those dates (other approved medical leave).
 */
export function planMedicalPay(days: MedicalDayIn[], paidBefore: (from: string, to: string) => number): MedicalDayOut[] {
  const taken = new Map<string, number>();
  return [...days].sort((a, b) => (a.date < b.date ? -1 : 1)).map((d) => {
    const how = String(d.pay.how), per = String(d.pay.per ?? 'none');
    let paid = how !== 'unpaid';
    if (paid && per !== 'none') {
      const from = per === 'month' ? `${d.date.slice(0, 7)}-01` : d.year.from;
      const to = per === 'month' ? `${d.date.slice(0, 7)}-${pad(lastDay(Number(d.date.slice(0, 4)), Number(d.date.slice(5, 7))))}` : d.year.to;
      const key = `${per}:${from}`, before = taken.get(key) ?? paidBefore(from, to);
      paid = Number(d.pay.days) - before >= 1 - 1e-9;
      taken.set(key, before + (paid ? 1 : 0));
    }
    return { date: d.date, paid, usesLeave: d.usesLeave === 'yes' || (d.usesLeave === 'after' && !paid) };
  });
}

/** Is a certificate needed for a medical leave from `from` to `to`? `rule` = medical.certificate for the first day. */
export function certificateNeeded(rule: RuleValue, from: string, to: string): boolean {
  if (rule.how === 'always') return true;
  if (rule.how === 'after') return daysFrom(from, to) + 1 > Number(rule.days);
  return false;
}
/** Too long for one medical leave? `rule` = medical.longest for the first day. Returns the most days, or null when it is fine. */
export function tooLong(rule: RuleValue, from: string, to: string): number | null {
  return rule.limited && daysFrom(from, to) + 1 > Number(rule.days) ? Number(rule.days) : null;
}

// ---- What the API sends ----

export interface MedicalDate {
  date: string;
  /** The status written on the register. */ code: string;
  paid: boolean;
  /** Also takes a day of ordinary paid leave. */ usesLeave: boolean;
  /** What was on the register before: put back if the medical leave is cancelled. */
  was: { statusId: string; code: string; hours: number; overtime: number; remarks: string | null } | null;
}
export interface MedicalRow {
  id: string; category: EmployeeCategory;
  employee: { id: string; number: string; name: string };
  site: { id: string; name: string };
  from: string; to: string;
  days: number; paidDays: number;
  /** Approved: the days on the register. */ dates: MedicalDate[];
  note: string; state: MedicalStatus;
  reportedBy: string; reportedAt: string; fromPhone: boolean;
  /** The certificate, if one was added; `needed` = the rule asks for one. */
  certificate: { name: string; mime: string; size: number; addedBy: string; addedAt: string } | null;
  certificateNeeded: boolean;
  comment: string | null; commentBy: string | null;
  decidedBy: string | null; decidedAt: string | null;
  /** Approved by whoever reported it. */ own: boolean;
  mayDecide: boolean; needsOther: boolean; mayCancel: boolean; mayComment: boolean;
  /** May add or change the certificate. */ mayAttach: boolean;
}
export interface MedicalPage { page: number; pageSize: number; total: number; rows: MedicalRow[] }

export interface MedicalPreview {
  days: (PreviewDay & { usesLeave: boolean })[];
  counted: number; paid: number; usesLeave: number;
  certificateNeeded: boolean;
  /** Why it cannot be reported, in plain words. */ problem: string | null;
  /** Marks it would replace. */ replaces: number;
}

/** Medical leave register: per person, the approved medical leave days in the period, and what still waits. */
export interface MedicalRegisterRow {
  /** The person's id. */ id: string;
  employee: { id: string; number: string; name: string; category: EmployeeCategory };
  site: { id: string; name: string };
  /** Approved medical leaves with a day in the period. */ leaves: number;
  days: number; paid: number; unpaid: number;
  /** Days that also used up ordinary paid leave. */ usesLeave: number;
  /** Reports in the period that wait for HR. */ waiting: number;
  /** Approved or waiting ones whose certificate is needed and missing. */ noCertificate: number;
}
export interface MedicalRegisterPage {
  from: string; to: string; rows: MedicalRegisterRow[];
  totals: { leaves: number; days: number; paid: number; unpaid: number; usesLeave: number; waiting: number; noCertificate: number };
}
