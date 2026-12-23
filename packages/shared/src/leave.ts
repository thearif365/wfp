import type { EmployeeCategory } from './employees';
import type { RuleValue } from './rules';

/**
 * Leave: paid and unpaid leave for whole days. Medical leave has its own workflow (Phase 6, part 2).
 *  - The kinds of leave are the attendance statuses whose meaning is paid leave or unpaid leave: no second list to keep.
 *  - The balance is never stored. It is worked out month by month from the allowance, what is on the register, and HR's adjustments.
 *  - Approved leave writes its mark on the register for every day it counts.
 */
export const LEAVE_STATUSES = ['pending', 'approved', 'refused', 'cancelled'] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];
export const ADJUSTMENT_KINDS = ['opening', 'change'] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];

/** Days are kept to two decimals, like the rules that give them. */
const r2 = (x: number) => Math.round(x * 100) / 100;
export const monthOf = (iso: string) => iso.slice(0, 7);
/** "2026-12" → "2027-01". */
export function nextMonth(m: string, by = 1): string {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const n = y * 12 + (mo - 1) + by;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
}
export const monthEnd = (m: string) => { const [y, mo] = m.split('-').map(Number) as [number, number]; return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`; };

/** One month of somebody's paid leave, with the rules that count for its first day. */
export interface LeaveMonthIn {
  month: string;
  /** leave.monthly */ allowance: number;
  /** leave.unused */ unused: RuleValue;
  /** leave.extra: unpaid | next | refused */ extra: string;
  /** Days of paid leave on the register. */ used: number;
  /** HR's changes in this month, + or −. */ change: number;
  /** HR set the balance at the start of this month: what came before does not count. */ opening: number | null;
}
export interface LeaveMonth {
  month: string;
  /** From the month before: negative when leave was taken from this month. Or the opening balance HR set. */ carried: number;
  allowance: number; change: number; used: number;
  /** Still to take this month. Negative: more was taken than there was. */ left: number;
  /** Goes on to the next month. */ next: number;
  opening: boolean;
}

/** The months in order, each with what it carries on. */
export function leaveMonths(list: LeaveMonthIn[]): LeaveMonth[] {
  let carry = 0;
  return list.map((m) => {
    const carried = m.opening ?? carry;
    const left = r2(carried + m.allowance + m.change - m.used);
    const how = m.unused.how;
    // More was taken than there was: only "taken from next month" moves it on; otherwise payroll treats those days as unpaid.
    const next = left < 0 ? (m.extra === 'next' ? left : 0) : how === 'carry' ? (m.unused.limited ? Math.min(left, Number(m.unused.most)) : left) : 0;
    carry = r2(next);
    return { month: m.month, carried: r2(carried), allowance: m.allowance, change: m.change, used: m.used, left, next: carry, opening: m.opening !== null };
  });
}

/** One date asked for, and whether it is a weekly or public holiday for that person. `how` = leave.holidays for that date. */
export interface LeaveDay { date: string; holiday: boolean; how: string }
/** The dates of a leave that count as leave days. A holiday counts as the rule says: never, only between days of leave, or always. */
export function countedDates(days: LeaveDay[]): string[] {
  const sorted = [...days].sort((a, b) => (a.date < b.date ? -1 : 1));
  const work = sorted.filter((d) => !d.holiday).map((d) => d.date);
  return sorted.filter((d) => !d.holiday || d.how === 'all' || (d.how === 'sandwich' && work.some((x) => x < d.date) && work.some((x) => x > d.date))).map((d) => d.date);
}

export interface LeavePlan {
  /** Dates of paid leave, and dates that become unpaid leave because the allowance is used up (leave.extra = unpaid). */
  paid: string[]; unpaid: string[];
  /** Not enough paid leave, and the rule refuses more: in which month, and how many days there were. */
  short: { month: string; left: number; extra: string } | null;
}
/**
 * Which counted dates of a paid leave are paid. `months` = the person's months up to the last month of the leave, without this leave.
 * `nextAllowance(m)` = leave.monthly of the month after m, for leave taken from next month's.
 */
export function planPaidLeave(months: LeaveMonthIn[], dates: string[], nextAllowance: (month: string) => number): LeavePlan {
  const list = months.map((m) => ({ ...m }));
  const paid: string[] = [], unpaid: string[] = [];
  const byMonth = new Map<string, string[]>();
  for (const d of [...dates].sort()) byMonth.set(monthOf(d), [...(byMonth.get(monthOf(d)) ?? []), d]);
  for (const [month, ds] of byMonth) {
    const m = list.find((x) => x.month === month);
    if (!m) throw new Error(`No month ${month} to plan in`);
    const left = leaveMonths(list).find((x) => x.month === month)!.left;
    const room = Math.max(0, m.extra === 'next' ? left + nextAllowance(month) : left);
    const take = Math.min(ds.length, Math.floor(room + 1e-9));
    paid.push(...ds.slice(0, take));
    m.used = r2(m.used + take);
    const rest = ds.slice(take);
    if (!rest.length) continue;
    if (m.extra !== 'unpaid') return { paid, unpaid, short: { month, left: Math.max(0, r2(left)), extra: m.extra } };
    unpaid.push(...rest);
  }
  return { paid, unpaid, short: null };
}

// ---- What the API sends ----

export interface LeaveDate {
  date: string;
  /** The status written on the register for it. */ code: string;
  paid: boolean;
  /** What was on the register before: put back if the leave is cancelled. */
  was: { statusId: string; code: string; hours: number; overtime: number; remarks: string | null } | null;
}
export interface LeaveRow {
  id: string; category: EmployeeCategory;
  employee: { id: string; number: string; name: string };
  site: { id: string; name: string };
  status: { id: string; code: string; name: string; paid: boolean };
  from: string; to: string;
  /** Days that count; for paid leave, how many of them became unpaid. */ days: number; unpaidDays: number;
  /** Approved: the days on the register. */ dates: LeaveDate[];
  reason: string; state: LeaveStatus;
  requestedBy: string; requestedAt: string; decidedBy: string | null; decidedAt: string | null; note: string | null;
  /** Approved by whoever asked for it. */ own: boolean;
  mayDecide: boolean; needsOther: boolean; mayCancel: boolean;
}
export interface LeavePage { page: number; pageSize: number; total: number; rows: LeaveRow[] }

/** One day of a leave before it is asked for or decided. */
export interface PreviewDay {
  date: string;
  /** Not counted: a holiday the rule leaves out. */ counted: boolean;
  holiday: string | null; paid: boolean;
  /** What the register has for it now. */ mark: string | null;
}
export interface LeavePreview {
  days: PreviewDay[]; counted: number; paid: number; unpaid: number;
  /** Paid leave still to take in the month of the first day, before this leave. */ left: number | null;
  /** Why it cannot be asked for, in plain words. */ problem: string | null;
  /** Marks the leave would replace. */ replaces: number;
}

export interface BalanceRow {
  /** The person's id. */ id: string;
  employee: { id: string; number: string; name: string; category: EmployeeCategory };
  site: { id: string; name: string };
  month: string; carried: number; allowance: number; change: number; used: number; left: number;
  /** Paid leave asked for in this month that waits for a decision. */ waiting: number;
  opening: boolean;
}
export interface BalancePage { page: number; pageSize: number; total: number; month: string; rows: BalanceRow[] }

export interface AdjustmentRow { id: string; month: string; kind: AdjustmentKind; days: number; reason: string; madeBy: string; madeAt: string }

// ---- The registers: per person, what the register holds for a period ----

export interface RegisterQuery { from: string; to: string; siteId?: string; projectId?: string; category?: EmployeeCategory; employeeId?: string; q?: string }
/** Leave register: days of each kind of leave on the register in the period, at the sites the reader may see. */
export interface LeaveRegisterRow {
  /** The person's id. */ id: string;
  employee: { id: string; number: string; name: string; category: EmployeeCategory };
  /** Where the last day of leave in the period was. */ site: { id: string; name: string };
  /** Days per kind of leave (status code). */ days: Record<string, number>;
  paid: number; unpaid: number;
  /** Paid leave left at the end of the month of the last day of the period. */ left: number;
}
export interface LeaveRegisterPage {
  from: string; to: string;
  kinds: { code: string; name: string; paid: boolean }[];
  rows: LeaveRegisterRow[];
  totals: { days: Record<string, number>; paid: number; unpaid: number };
}
