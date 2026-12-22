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
export type PayLineCode = 'days' | 'holidays' | 'leave' | 'medical' | 'holidayWork' | 'overtime' | 'allowance' | 'deduction' | 'adjustment' | 'advance' | 'rounding';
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
    if (meaning === 'paid_leave') { pay('leave', 1); return out; }
    if (meaning === 'medical') { pay('medical', e.medicalPaid ? r.medicalPart : 0); return out; }
    if (meaning !== 'present' && meaning !== 'half') return out;

    // At work.
    const part = meaning === 'present' ? 1 : r.halfPart;
    let otHours = countedOvertime(r.overtimeRounding, e.overtime);
    if (holiday && r.holidayWork.how === 'overtime') { otHours += e.hours; out.note = 'Work on a holiday: all hours count as overtime.'; }
    else pay(holiday ? 'holidayWork' : 'days', part, holiday && r.holidayWork.how === 'times' ? Number(r.holidayWork.times) : 1);

    if (otHours > 0) {
      const fromEntry = countedOvertime(r.overtimeRounding, e.overtime);
      const waiting = r.overtimeApproval && e.overtimeStatus !== 'approved';
      if (!r.overtimePaid) { out.note = out.note ?? 'Overtime is not paid.'; otHours = 0; }
      else if (e.overtimeStatus === 'refused' || waiting) {
        otHours -= fromEntry;
        if (fromEntry > 0) {
          out.note = e.overtimeStatus === 'refused' ? 'Overtime was refused.' : 'Overtime waits for approval: not paid.';
          if (e.overtimeStatus !== 'refused') problems.push({ kind: 'overtime', date: d.date, text: out.note });
        }
      }
      if (otHours > 0) {
        const fixed = r.overtimeRate.how === 'fixed';
        if (!fixed && d.wage === null) noWage = true;
        else {
          const rate = rate4(fixed ? Number(r.overtimeRate.amount) : (d.wage! / r.standardHours) * Number(holiday ? r.multiplier.holiday : r.multiplier.workday));
          out.overtime = otHours;
          out.overtimePay = fromCents(lineCents(otHours, rate));
          add('overtime', rate, otHours);
        }
      }
    }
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
    days, lines, problems,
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
