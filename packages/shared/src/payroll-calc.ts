import { countedOvertime, type OvertimeStatus, type StatusMeaning } from './attendance';
import type { DayKind } from './holidays';
import { fromCents, toCents } from './money';
import { shareAdvances } from './payroll';
import type { RuleValue } from './rules';

/*
 * The labor pay of one person for one pay period, worked out from facts the caller gathers: no database here, so every rule option
 * is tested in milliseconds (tests/payroll-calc.test.ts). docs/ARCHITECTURE.md section 7 has the formulas.
 * Each line is rounded to cents, half up; only the final net follows payroll.rounding, and the difference is a line of its own.
 */

/** The rules that count for one day, read for that person, place and date. */
export interface DayRules {
  /** hours.standard */ standardHours: number;
  /** attendance.halfDay: the part of a half day that is paid, 0..1. */ halfPart: number;
  /** overtime.paid */ overtimePaid: boolean;
  /** overtime.rate */ overtimeRate: RuleValue;
  /** overtime.multiplier */ multiplier: RuleValue;
  /** overtime.approval */ overtimeApproval: boolean;
  /** overtime.rounding */ overtimeRounding: RuleValue;
  /** labor.holidayWork */ holidayWork: RuleValue;
  /** payroll.drafts: wait | count | leave */ drafts: string;
  /** medical.pay: the part of a paid medical day that is paid, 0..1. */ medicalPart: number;
}

export interface PayEntry {
  /** The sheet: submitted (or locked), or still a draft. */ state: 'submitted' | 'draft';
  code: string; meaning: StatusMeaning; hours: number; overtime: number; overtimeStatus: OvertimeStatus;
  /** Approved medical leave says this day is paid (medical.pay, its days a year …). */ medicalPaid: boolean;
  /** Paid leave above the balance of its month (leave.extra = unpaid): not paid. */ leaveOver?: boolean;
}

export interface PayDayIn {
  date: string; siteId: string; projectId: string | null;
  /** Joined, not yet left, and at a site that day. */ employed: boolean;
  kind: DayKind;
  entry: PayEntry | null;
  /** The daily wage on that date; null = none set. */ wage: number | null;
  /** For a weekly holiday paid "around": present on the working day before and after. */ aroundOk?: boolean;
  rules: DayRules;
}

export interface PayComponentIn { id: string; name: string; kind: 'allowance' | 'deduction'; basis: 'day' | 'period'; amount: number; from: string; to: string | null }
export interface PayAdjustmentIn { id: string; label: string; kind: 'earning' | 'deduction'; amount: number }
export interface PayAdvanceIn { id: string; number: string; /** What this payroll would take (advanceDue). */ due: number }

export interface LaborPayIn {
  days: PayDayIn[];
  components: PayComponentIn[];
  adjustments: PayAdjustmentIn[];
  /** Oldest first. */ advances: PayAdvanceIn[];
  /** payroll.advances */ advancePercent: number;
  /** payroll.rounding */ rounding: RuleValue;
}

export type DayState = 'submitted' | 'draft' | 'left' | 'missing' | 'none';
export interface PayDayOut {
  date: string; siteId: string; projectId: string | null; dayKind: DayKind['kind']; holiday: string | null; state: DayState;
  code: string | null; meaning: StatusMeaning | null; hours: number; overtime: number; wage: number | null;
  part: number; pay: number; overtimePay: number; note: string | null;
}

export type PayLineKind = 'earning' | 'deduction' | 'advance' | 'rounding';
export type PayLineCode = 'days' | 'holidays' | 'leave' | 'medical' | 'holidayWork' | 'overtime' | 'allowance' | 'deduction' | 'adjustment' | 'advance' | 'rounding'
  | 'salary' | 'absence' | 'unpaidLeave' | 'extraLeave' | 'half' | 'unpaidMedical' | 'unpaidHolidays';
export interface PayLine { kind: PayLineKind; code: PayLineCode; label: string; quantity: number | null; rate: number | null; amount: number; refId: string | null }

/** Problems: the first three hold the payroll up; the others are for HR to look at. */
export type PayProblemKind = 'missing' | 'draft' | 'noWage' | 'overtime' | 'short' | 'holidayMark';
export const BLOCKING: PayProblemKind[] = ['missing', 'draft', 'noWage'];
export interface PayProblem { kind: PayProblemKind; date?: string; text: string }

export interface LaborPayOut {
  days: PayDayOut[]; lines: PayLine[]; problems: PayProblem[];
  daysPaid: number; overtimeHours: number;
  gross: number; deductions: number; advances: number; rounding: number; net: number;
  /** Deductions the pay could not cover. */ short: number;
}

const LABEL: Record<'days' | 'holidays' | 'leave' | 'medical' | 'holidayWork' | 'overtime', string> = {
  days: 'Days worked', holidays: 'Paid holidays', leave: 'Paid leave', medical: 'Medical leave', holidayWork: 'Work on holidays', overtime: 'Overtime hours',
};

/** quantity × rate in cents, half up, with the rate kept to 4 places and the quantity to 2 (no float drift). */
export function lineCents(quantity: number, rate: number): number {
  const micro = Math.round(quantity * 100) * Math.round(rate * 10_000); // 1e-6 units
  return Math.sign(micro) * Math.floor((Math.abs(micro) + 5_000) / 10_000);
}
const rate4 = (v: number) => Math.round(v * 10_000) / 10_000;

/** The final net under payroll.rounding. */
export function roundPay(net: number, rule: RuleValue): number {
  if (rule.how === 'none') return net;
  const step = Number(rule.to) * 100, c = toCents(net);
  return fromCents((rule.how === 'down' ? Math.floor(c / step) : Math.floor((c + step / 2) / step)) * step);
}

/** One person's labor pay for a pay period. */
export function laborPay(input: LaborPayIn): LaborPayOut {
  const problems: PayProblem[] = [];
  const groups = new Map<string, { code: keyof typeof LABEL; rate: number; quantity: number }>();
  const add = (code: keyof typeof LABEL, rate: number, quantity: number) => {
    if (!quantity) return;
    const key = `${code}|${rate}`;
    const g = groups.get(key) ?? { code, rate, quantity: 0 };
    g.quantity = Math.round((g.quantity + quantity) * 10_000) / 10_000;
    groups.set(key, g);
  };
  let noWage = false;

  const days = input.days.map((d): PayDayOut => {
    const out: PayDayOut = {
      date: d.date, siteId: d.siteId, projectId: d.projectId, dayKind: d.kind.kind, holiday: d.kind.kind === 'work' ? null : d.kind.holiday, state: 'none',
      code: d.entry?.code ?? null, meaning: d.entry?.meaning ?? null, hours: d.entry?.hours ?? 0, overtime: 0, wage: d.wage, part: 0, pay: 0, overtimePay: 0, note: null,
    };
    if (!d.employed) return out;
    const r = d.rules, holiday = d.kind.kind !== 'work';
    let e = d.entry;
    if (!e) {
      out.state = 'missing';
      if (!holiday) { problems.push({ kind: 'missing', date: d.date, text: 'Nothing is entered for this day.' }); return out; }
    } else if (e.state === 'draft') {
      out.state = r.drafts === 'leave' ? 'left' : 'draft';
      if (r.drafts === 'leave') { out.note = 'Still a draft: left out, paid later as an adjustment.'; return out; }
      if (r.drafts === 'wait') problems.push({ kind: 'draft', date: d.date, text: 'This day is still a draft. Submit it first.' });
    } else out.state = 'submitted';

    const pay = (code: keyof typeof LABEL, part: number, factor = 1) => {
      out.part = part;
      if (!part) return;
      if (d.wage === null) { noWage = true; return; }
      const rate = rate4(d.wage * factor);
      out.pay = fromCents(lineCents(part, rate));
      add(code, rate, part);
    };
    const meaning = e?.meaning ?? null;
    const notWorked = !e || meaning === 'holiday';

    if (holiday && notWorked) {
      const paid = d.kind.kind !== 'work' && (d.kind.paid === true || (d.kind.paid === 'around' && d.aroundOk === true));
      if (d.kind.kind !== 'work' && d.kind.paid === 'around' && !d.aroundOk) out.note = 'Not present on the working day before and after: not paid.';
      pay('holidays', paid ? 1 : 0);
      return out;
    }
    if (!e) return out;
    if (meaning === 'holiday') { out.note = 'Marked as a holiday on a working day: not paid.'; problems.push({ kind: 'holidayMark', date: d.date, text: out.note }); return out; }
    if (meaning === 'paid_leave') { if (e.leaveOver) out.note = 'Paid leave above the allowance: not paid.'; pay('leave', e.leaveOver ? 0 : 1); return out; }
    if (meaning === 'medical') { pay('medical', e.medicalPaid ? r.medicalPart : 0); return out; }
    if (meaning !== 'present' && meaning !== 'half') return out;

    // At work.
    const part = meaning === 'present' ? 1 : r.halfPart;
    let otHours = countedOvertime(r.overtimeRounding, e.overtime);
    if (holiday && r.holidayWork.how === 'overtime') { otHours += e.hours; out.note = 'Work on a holiday: all hours count as overtime.'; }
    else pay(holiday ? 'holidayWork' : 'days', part, holiday && r.holidayWork.how === 'times' ? Number(r.holidayWork.times) : 1);

    if (otHours > 0 && overtime(out, e, r, holiday, otHours, d.wage, problems, (rate, h) => add('overtime', rate, h)) === 'noWage') noWage = true;
    return out;
  });
  if (noWage) problems.push({ kind: 'noWage', text: 'No daily wage is set for some paid days.' });

  const lines: PayLine[] = [];
  const order: (keyof typeof LABEL)[] = ['days', 'holidayWork', 'holidays', 'leave', 'medical', 'overtime'];
  for (const code of order) {
    for (const g of [...groups.values()].filter((x) => x.code === code).sort((a, b) => a.rate - b.rate)) {
      lines.push({ kind: 'earning', code, label: LABEL[code], quantity: g.quantity, rate: g.rate, amount: fromCents(lineCents(g.quantity, g.rate)), refId: null });
    }
  }
  return { days, ...settle(lines, days, problems, input) };
}

/** Allowances, deductions, one-off amounts, advances and rounding: the same for labor and staff. */
function settle(lines: PayLine[], days: PayDayOut[], problems: PayProblem[], input: Pick<LaborPayIn, 'components' | 'adjustments' | 'advances' | 'advancePercent' | 'rounding'>): Omit<LaborPayOut, 'days'> {
  const employed = days.filter((d) => d.state !== 'none');
  for (const c of input.components) {
    const within = employed.filter((d) => d.date >= c.from && (!c.to || d.date <= c.to));
    const quantity = c.basis === 'period' ? (within.length ? 1 : 0) : Math.round(within.reduce((s, d) => s + d.part, 0) * 100) / 100;
    if (!quantity) continue;
    const allowance = c.kind === 'allowance';
    lines.push({ kind: allowance ? 'earning' : 'deduction', code: allowance ? 'allowance' : 'deduction', label: c.name, quantity, rate: c.amount, amount: fromCents(lineCents(quantity, c.amount)), refId: c.id });
  }
  for (const a of input.adjustments) {
    lines.push({ kind: a.kind === 'earning' ? 'earning' : 'deduction', code: 'adjustment', label: a.label, quantity: null, rate: null, amount: fromCents(toCents(a.amount)), refId: a.id });
  }

  const sum = (kind: PayLineKind) => lines.filter((l) => l.kind === kind).reduce((s, l) => s + toCents(l.amount), 0);
  const gross = sum('earning'), deductions = sum('deduction');
  const before = gross - deductions;
  const short = before < 0 ? -before : 0;
  if (short) problems.push({ kind: 'short', text: `The deductions are ${fromCents(short).toFixed(2)} more than the pay. The pay stops at zero.` });
  const room = Math.max(0, before);
  const taken = shareAdvances(input.advances.map((a) => a.due), fromCents(room), input.advancePercent);
  input.advances.forEach((a, i) => {
    if (taken[i]! > 0) lines.push({ kind: 'advance', code: 'advance', label: `Advance ${a.number}`, quantity: null, rate: null, amount: taken[i]!, refId: a.id });
  });
  const advances = sum('advance');
  const net = room - advances;
  const rounded = toCents(roundPay(fromCents(net), input.rounding));
  if (rounded !== net) lines.push({ kind: 'rounding', code: 'rounding', label: 'Rounding', quantity: null, rate: null, amount: fromCents(rounded - net), refId: null });

  return {
    lines, problems,
    daysPaid: Math.round(employed.reduce((s, d) => s + d.part, 0) * 100) / 100,
    overtimeHours: Math.round(employed.reduce((s, d) => s + d.overtime, 0) * 100) / 100,
    gross: fromCents(gross), deductions: fromCents(deductions), advances: fromCents(advances), rounding: fromCents(rounded - net), net: fromCents(rounded), short: fromCents(short),
  };
}

/** For "paid only if present the working day before and after": the nearest working days on each side, and whether they were at work. */
export function presentAround(date: string, isWorkDay: (d: string) => boolean, atWorkOn: (d: string) => boolean | null, addDays: (d: string, n: number) => string): boolean {
  const look = (step: number) => {
    let d = date;
    for (let i = 0; i < 14; i++) { d = addDays(d, step); if (isWorkDay(d)) return atWorkOn(d) === true; }
    return false;
  };
  return look(-1) && look(1);
}

/** Overtime of one day, labor or staff: approval, "not paid", a fixed rate, or the day's pay ÷ hours × multiplier. `dayPay` is the wage or salary ÷ divisor. */
function overtime(out: PayDayOut, e: PayEntry, r: OvertimeRules, holiday: boolean, hours: number, dayPay: number | null, problems: PayProblem[], add: (rate: number, hours: number) => void): 'ok' | 'noWage' {
  const fromEntry = countedOvertime(r.overtimeRounding, e.overtime);
  let otHours = hours;
  const waiting = r.overtimeApproval && e.overtimeStatus !== 'approved';
  if (!r.overtimePaid) { out.note = out.note ?? 'Overtime is not paid.'; return 'ok'; }
  if (e.overtimeStatus === 'refused' || waiting) {
    otHours -= fromEntry;
    if (fromEntry > 0) {
      out.note = e.overtimeStatus === 'refused' ? 'Overtime was refused.' : 'Overtime waits for approval: not paid.';
      if (e.overtimeStatus !== 'refused') problems.push({ kind: 'overtime', date: out.date, text: out.note });
    }
  }
  if (otHours <= 0) return 'ok';
  const fixed = r.overtimeRate.how === 'fixed';
  if (!fixed && dayPay === null) return 'noWage';
  const rate = rate4(fixed ? Number(r.overtimeRate.amount) : (dayPay! / r.standardHours) * Number(holiday ? r.multiplier.holiday : r.multiplier.workday));
  out.overtime = otHours;
  out.overtimePay = fromCents(lineCents(otHours, rate));
  add(rate, otHours);
  return 'ok';
}

// ---- Staff: a monthly salary ----

type OvertimeRules = Pick<DayRules, 'standardHours' | 'overtimePaid' | 'overtimeRate' | 'multiplier' | 'overtimeApproval' | 'overtimeRounding'>;

/** The rules that count for one day of a staff member. */
export interface StaffDayRules extends Omit<DayRules, 'holidayWork'> {
  /** staff.holidays */ weeklyPaid: boolean; publicPaid: boolean;
  /** staff.noSheet: wait | present */ noSheet: string;
  /** staff.betweenAbsences */ betweenAbsences: boolean;
}

export interface StaffDayIn {
  date: string; siteId: string; projectId: string | null;
  /** Joined, not yet left, and at a site that day. */ employed: boolean;
  kind: DayKind;
  entry: PayEntry | null;
  /** The monthly salary on that date; null = none set. */ salary: number | null;
  rules: StaffDayRules;
}

export interface StaffPayIn {
  /** Every day of the salary month, in order. */ days: StaffDayIn[];
  /** staff.divisor */ divisor: RuleValue;
  /** staff.partMonth: calendar | divisor */ partMonth: string;
  components: PayComponentIn[];
  adjustments: PayAdjustmentIn[];
  /** Oldest first. */ advances: PayAdvanceIn[];
  /** payroll.advances */ advancePercent: number;
  /** payroll.rounding */ rounding: RuleValue;
}

/** Why a day of salary is taken off. */
const STAFF_LESS = {
  absence: 'Absent days', unpaidLeave: 'Unpaid leave', extraLeave: 'Leave above the allowance', half: 'Half days, unpaid part',
  unpaidMedical: 'Unpaid medical leave', unpaidHolidays: 'Unpaid holidays',
} as const;
type StaffLess = keyof typeof STAFF_LESS;

/** The days a salary is divided by, for one salary month. */
export function salaryDivisor(rule: RuleValue, days: { kind: DayKind }[]): number {
  if (rule.how === 'calendar') return days.length;
  if (rule.how === 'working') return Math.max(1, days.filter((d) => d.kind.kind === 'work').length);
  if (rule.how === 'own') return Number(rule.days);
  return 30;
}

/**
 * One staff member's salary for a salary month. The salary is paid for the month, less the days that are not paid, each at
 * salary ÷ divisor (staff.divisor). Someone who joins or leaves inside the month gets the part staff.partMonth says. A salary
 * changed inside the month counts each day at its own salary. docs/ARCHITECTURE.md section 7 has the formulas.
 */
export function staffPay(input: StaffPayIn): LaborPayOut {
  const problems: PayProblem[] = [];
  const all = input.days, N = all.length, D = salaryDivisor(input.divisor, all);
  const less = new Map<string, { code: StaffLess; rate: number; quantity: number }>();
  const otGroups = new Map<number, number>();
  let noSalary = false;
  const at = (d: StaffDayIn | undefined) => (d && d.employed && d.entry ? d.entry.meaning : null);
  /** The nearest working day before (step -1) or after (+1) inside the month. */
  const nearWork = (i: number, step: number) => { for (let j = i + step; j >= 0 && j < N; j += step) if (all[j]!.kind.kind === 'work') return all[j]; return undefined; };

  const days = all.map((d, i): PayDayOut => {
    const dayRate = d.salary === null ? null : rate4(d.salary / D);
    const out: PayDayOut = {
      date: d.date, siteId: d.siteId, projectId: d.projectId, dayKind: d.kind.kind, holiday: d.kind.kind === 'work' ? null : d.kind.holiday, state: 'none',
      code: d.entry?.code ?? null, meaning: d.entry?.meaning ?? null, hours: d.entry?.hours ?? 0, overtime: 0, wage: dayRate, part: 0, pay: 0, overtimePay: 0, note: null,
    };
    if (!d.employed) return out;
    if (d.salary === null) noSalary = true;
    const r = d.rules, holiday = d.kind.kind !== 'work';
    let e = d.entry;
    out.state = 'submitted';
    if (!e) {
      out.state = 'missing';
      if (!holiday) {
        if (r.noSheet !== 'present') { problems.push({ kind: 'missing', date: d.date, text: 'Nothing is entered for this day.' }); return out; }
        out.note = 'Nothing entered: counted as present.';
      }
    } else if (e.state === 'draft') {
      out.state = r.drafts === 'leave' ? 'left' : 'draft';
      if (r.drafts === 'leave') { out.note = 'Still a draft: counted as present; a change later becomes an adjustment.'; e = null; }
      else if (r.drafts === 'wait') problems.push({ kind: 'draft', date: d.date, text: 'This day is still a draft. Submit it first.' });
    }
    let off = 0, why: StaffLess | null = null;
    const meaning = e?.meaning ?? null, working = meaning === 'present' || meaning === 'half';
    if (holiday && !working) {
      const paid = d.kind.kind === 'weekly' ? r.weeklyPaid : r.publicPaid;
      if (!paid) { off = 1; why = 'unpaidHolidays'; }
      else if (r.betweenAbsences && at(nearWork(i, -1)) === 'absent' && at(nearWork(i, 1)) === 'absent') { off = 1; why = 'absence'; out.note = 'A holiday between two absences: deducted.'; }
    } else if (!holiday) {
      if (meaning === 'absent') { off = 1; why = 'absence'; }
      else if (meaning === 'unpaid_leave') { off = 1; why = 'unpaidLeave'; }
      else if (meaning === 'paid_leave' && e?.leaveOver) { off = 1; why = 'extraLeave'; out.note = 'Paid leave above the allowance: deducted.'; }
      else if (meaning === 'medical') { off = 1 - (e!.medicalPaid ? r.medicalPart : 0); why = 'unpaidMedical'; }
      else if (meaning === 'half') { off = 1 - r.halfPart; why = 'half'; }
      else if (meaning === 'holiday') { off = 1; why = 'absence'; out.note = 'Marked as a holiday on a working day: deducted.'; problems.push({ kind: 'holidayMark', date: d.date, text: out.note }); }
    }
    off = Math.round(off * 10_000) / 10_000;
    out.part = Math.round((1 - off) * 10_000) / 10_000;
    if (dayRate !== null) out.pay = fromCents(lineCents(out.part, dayRate));
    if (off > 0 && why && dayRate !== null) {
      const key = `${why}|${dayRate}`, g = less.get(key) ?? { code: why, rate: dayRate, quantity: 0 };
      g.quantity = Math.round((g.quantity + off) * 10_000) / 10_000;
      less.set(key, g);
    }
    if (e && working) {
      const hours = countedOvertime(r.overtimeRounding, e.overtime);
      if (hours > 0 && overtime(out, e, r, holiday, hours, d.salary === null ? null : d.salary / D, problems, (rate, h) => otGroups.set(rate, Math.round(((otGroups.get(rate) ?? 0) + h) * 10_000) / 10_000)) === 'noWage') noSalary = true;
    }
    return out;
  });
  if (noSalary) problems.push({ kind: 'noWage', text: 'No salary is set for some days.' });

  // The salary for the month: whole, or the part of the days employed; each salary of the month for its own days.
  const lines: PayLine[] = [];
  const employed = all.filter((d) => d.employed && d.salary !== null);
  const whole = employed.length === N;
  const bySalary = new Map<number, StaffDayIn[]>();
  for (const d of employed) bySalary.set(d.salary!, [...(bySalary.get(d.salary!) ?? []), d]);
  for (const [salary, list] of bySalary) {
    if (whole && bySalary.size === 1) { lines.push({ kind: 'earning', code: 'salary', label: 'Salary', quantity: null, rate: null, amount: salary, refId: null }); continue; }
    if (whole || input.partMonth !== 'divisor') {
      lines.push({ kind: 'earning', code: 'salary', label: `Salary, ${list.length} of ${N} days`, quantity: list.length, rate: null, amount: fromCents(Math.round((toCents(salary) * list.length) / N)), refId: null });
    } else {
      const counted = input.divisor.how === 'working' ? list.filter((d) => d.kind.kind === 'work').length : list.length;
      const amount = Math.min(lineCents(counted, rate4(salary / D)), toCents(salary));
      lines.push({ kind: 'earning', code: 'salary', label: 'Salary for the days employed', quantity: counted, rate: rate4(salary / D), amount: fromCents(amount), refId: null });
    }
  }
  for (const [rate, quantity] of [...otGroups].sort((a, b) => a[0] - b[0])) {
    lines.push({ kind: 'earning', code: 'overtime', label: LABEL.overtime, quantity, rate, amount: fromCents(lineCents(quantity, rate)), refId: null });
  }
  for (const code of Object.keys(STAFF_LESS) as StaffLess[]) {
    for (const g of [...less.values()].filter((x) => x.code === code).sort((a, b) => a.rate - b.rate)) {
      lines.push({ kind: 'deduction', code, label: STAFF_LESS[code], quantity: g.quantity, rate: g.rate, amount: fromCents(lineCents(g.quantity, g.rate)), refId: null });
    }
  }
  return { days, ...settle(lines, days, problems, input) };
}
