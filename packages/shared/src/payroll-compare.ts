import { toCents } from './money';
import type { SheetCell } from './employee-import';

/**
 * The side-by-side check before go-live: HR picks the old wage or salary sheet (Excel) of the same period, and each person's old pay is
 * set beside what this payroll gives, with the reason for a difference. Nothing is stored; the browser reads the sheet and compares.
 */
export const COMPARE_MAX_ROWS = 5000;
export const COMPARE_FIELDS = ['number', 'cnic', 'name', 'net', 'gross', 'days', 'overtimeHours', 'deductions', 'advances'] as const;
export type CompareField = (typeof COMPARE_FIELDS)[number];
/** The figures that can explain a difference, in the order they are looked at. */
export const COMPARE_FIGURES = ['days', 'overtimeHours', 'gross', 'deductions', 'advances'] as const;
export type CompareFigure = (typeof COMPARE_FIGURES)[number];

/** Headings that mean each field (letters only, small). */
const HEADINGS: Record<CompareField, string[]> = {
  number: ['employeenumber', 'number', 'empno', 'employeeno', 'employeeid', 'empid', 'employeecode'],
  cnic: ['cnic', 'cnicnumber', 'cnicno', 'nic', 'idcard', 'idcardnumber'],
  name: ['name', 'fullname', 'employeename', 'workername', 'employee', 'worker'],
  net: ['net', 'netpay', 'netpayable', 'netsalary', 'netwages', 'netwage', 'netamount', 'payable', 'amountpayable', 'amountpaid', 'paid', 'totalpaid', 'takehome'],
  gross: ['gross', 'grosspay', 'grosswages', 'grosswage', 'grosssalary', 'grossamount', 'totalearnings', 'earnings'],
  days: ['days', 'dayspaid', 'paiddays', 'daysworked', 'present', 'presentdays', 'workingdays', 'attendance', 'payabledays'],
  overtimeHours: ['overtime', 'overtimehours', 'ot', 'othours', 'othrs', 'overtimehrs'],
  deductions: ['deductions', 'deduction', 'totaldeductions', 'otherdeductions'],
  advances: ['advance', 'advances', 'advancerecovery', 'advancerecoveries', 'advancededucted', 'loan', 'loanrecovery'],
};
export const COMPARE_LABELS: Record<CompareField, string> = {
  number: 'Employee number', cnic: 'CNIC', name: 'Name', net: 'Net pay', gross: 'Gross pay', days: 'Days paid', overtimeHours: 'Overtime hours', deductions: 'Deductions', advances: 'Advances',
};

const letters = (s: string) => s.replace(/\(.*?\)/g, '').toLowerCase().replace(/[^a-z]/g, '');
const FIELD_OF = new Map<string, CompareField>(COMPARE_FIELDS.flatMap((f) => HEADINGS[f].map((h) => [h, f] as const)));
const fieldOf = (c: SheetCell) => (typeof c === 'string' ? FIELD_OF.get(letters(c)) : undefined);

/** One person on the old sheet. Money in cents, days and hours as numbers. `row` is the row number in Excel. */
export interface OldPayRow {
  row: number; number?: string; cnic?: string; name?: string;
  net: number; gross?: number; days?: number; overtimeHours?: number; deductions?: number; advances?: number;
}
export interface OldSheet { rows: OldPayRow[]; columns: CompareField[]; headingRow: number; skipped: number[] }

/** "1,500.50", "Rs. 1500", "(200)" or 1500.5 as a number; null when it is not one. */
export function sheetNumber(v: SheetCell): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let s = v.trim().replace(/^(rs\.?|pkr)\s*/i, '').replace(/,/g, '').replace(/\s/g, '');
  const negative = /^\(.*\)$/.test(s) || s.startsWith('-');
  s = s.replace(/[()-]/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return (negative ? -1 : 1) * Number(s);
}
const text = (v: SheetCell) => (v === null || v === undefined ? '' : typeof v === 'number' ? String(v) : v.trim());

/**
 * Finds the heading row (one with net pay and a number, CNIC or name, in the first 20 rows) and reads the people under it. A row with a
 * person but no net pay is listed in `skipped`; total and empty rows are passed over. Throws with what to do when it is not such a sheet.
 */
export function readOldPaySheet(cells: SheetCell[][]): OldSheet {
  const at = cells.slice(0, 20).findIndex((r) => {
    const f = Array.from(r ?? [], fieldOf);
    return f.includes('net') && (f.includes('number') || f.includes('cnic') || f.includes('name'));
  });
  if (at < 0) throw new Error('No headings found. The sheet needs a row of headings with the net pay and the employee number, CNIC or name.');
  const fields = Array.from(cells[at]!, fieldOf);
  const twice = fields.find((f, i) => f && fields.indexOf(f) !== i);
  if (twice) throw new Error(`Two columns mean "${COMPARE_LABELS[twice]}". Delete one of them, or rename it.`);
  const rows: OldPayRow[] = [], skipped: number[] = [];
  for (let r = at + 1; r < cells.length; r++) {
    const line = cells[r] ?? [];
    const get = (f: CompareField) => { const i = fields.indexOf(f); return i < 0 ? undefined : line[i]; };
    const who = { number: text(get('number')), cnic: text(get('cnic')), name: text(get('name')) };
    if (!who.number && !who.cnic && !who.name) continue;
    if (/^(grand\s*)?total/i.test(who.name) || /^(grand\s*)?total/i.test(who.number)) continue;
    const net = sheetNumber(get('net') ?? null);
    if (net === null) { skipped.push(r + 1); continue; }
    const row: OldPayRow = { row: r + 1, net: toCents(net) };
    if (who.number) row.number = who.number;
    if (who.cnic) row.cnic = who.cnic;
    if (who.name) row.name = who.name;
    for (const f of ['gross', 'deductions', 'advances'] as const) { const n = sheetNumber(get(f) ?? null); if (n !== null) row[f] = toCents(n); }
    for (const f of ['days', 'overtimeHours'] as const) { const n = sheetNumber(get(f) ?? null); if (n !== null) row[f] = n; }
    rows.push(row);
  }
  if (!rows.length) throw new Error('There is nobody with a net pay under the headings.');
  if (rows.length > COMPARE_MAX_ROWS) throw new Error(`The sheet has ${rows.length} people. Keep only the people of this payroll.`);
  return { rows, columns: fields.filter((f): f is CompareField => !!f), headingRow: at + 1, skipped };
}

/** One person of this payroll. Money in cents. */
export interface NewPay { id: string; employeeId: string; number: string; cnic: string | null; name: string; days: number; overtimeHours: number; gross: number; deductions: number; advances: number; net: number }

export type CompareState = 'same' | 'different' | 'onlyNew' | 'onlyOld';
export interface CompareRow {
  state: CompareState;
  now: NewPay | null; old: OldPayRow | null;
  /** How it was matched. */ by: 'number' | 'cnic' | 'name' | null;
  /** New net less old net, in cents (null when one side is missing). */ difference: number | null;
  /** Each figure on both sides that is not the same: new less old (cents for money, days or hours). */ figures: Partial<Record<CompareFigure, number>>;
  why: string[];
}
export interface Comparison {
  rows: CompareRow[];
  totals: { old: number; now: number; difference: number; same: number; different: number; onlyNew: number; onlyOld: number };
}

const digits = (s?: string | null) => (s ?? '').replace(/\D/g, '');
const nameKey = (s?: string | null) => (s ?? '').toLowerCase().replace(/[^a-z\u0600-\u06ff]/g, '');
const plural = (n: number, one: string, many = `${one}s`) => `${Math.abs(n)} ${Math.abs(n) === 1 ? one : many}`;
const money = (cents: number) => (Math.abs(cents) / 100).toLocaleString('en', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });

/** The reasons a difference has, in words, from the figures that differ. */
export function compareReasons(figures: Partial<Record<CompareFigure, number>>, difference: number): string[] {
  const why: string[] = [];
  const f = figures;
  if (f.days) why.push(`${plural(f.days, 'day')} ${f.days > 0 ? 'more' : 'fewer'} paid here`);
  if (f.overtimeHours) why.push(`${plural(f.overtimeHours, 'overtime hour')} ${f.overtimeHours > 0 ? 'more' : 'fewer'} here`);
  if (f.gross && !f.days && !f.overtimeHours) why.push(`gross pay ${money(f.gross)} ${f.gross > 0 ? 'more' : 'less'} here with the same days: check the wage or salary rate and allowances`);
  if (f.deductions) why.push(`deductions ${money(f.deductions)} ${f.deductions > 0 ? 'more' : 'less'} here`);
  if (f.advances) why.push(`advance recovery ${money(f.advances)} ${f.advances > 0 ? 'more' : 'less'} here`);
  if (!why.length) why.push(Math.abs(difference) <= 100 ? 'rounding: check the rounding rule' : 'only the net differs: check allowances, one-off amounts and rounding');
  return why;
}

/**
 * Sets each person of the old sheet beside this payroll: matched by employee number, then CNIC (digits only), then name (only when one
 * person has it on each side). `sameUpTo`: a difference of at most so many cents counts as the same (old sheets often round to rupees).
 */
export function comparePay(now: NewPay[], old: OldPayRow[], sameUpTo = 0): Comparison {
  const byNumber = new Map(now.map((p) => [p.number.trim().toLowerCase(), p]));
  const byCnic = new Map(now.filter((p) => digits(p.cnic).length >= 13).map((p) => [digits(p.cnic), p]));
  const names = new Map<string, NewPay[]>();
  for (const p of now) names.set(nameKey(p.name), [...(names.get(nameKey(p.name)) ?? []), p]);
  const oldNames = new Map<string, number>();
  for (const o of old) if (o.name) oldNames.set(nameKey(o.name), (oldNames.get(nameKey(o.name)) ?? 0) + 1);

  const taken = new Map<string, OldPayRow>();
  const rows: CompareRow[] = [];
  for (const o of old) {
    let p: NewPay | undefined, by: CompareRow['by'] = null;
    if (o.number && (p = byNumber.get(o.number.trim().toLowerCase()))) by = 'number';
    else if (digits(o.cnic).length >= 13 && (p = byCnic.get(digits(o.cnic)))) by = 'cnic';
    else if (o.name && names.get(nameKey(o.name))?.length === 1 && oldNames.get(nameKey(o.name)) === 1) { p = names.get(nameKey(o.name))![0]; by = 'name'; }
    if (!p) { rows.push({ state: 'onlyOld', now: null, old: o, by: null, difference: null, figures: {}, why: ['not in this payroll: another site or period, or the number, CNIC and name do not match anybody'] }); continue; }
    if (taken.has(p.id)) { rows.push({ state: 'onlyOld', now: null, old: o, by: null, difference: null, figures: {}, why: [`${p.name} is on the old sheet twice (row ${taken.get(p.id)!.row} too)`] }); continue; }
    taken.set(p.id, o);
    const difference = p.net - o.net;
    const figures: Partial<Record<CompareFigure, number>> = {};
    for (const f of COMPARE_FIGURES) {
      const was = o[f];
      if (was === undefined) continue;
      const is = f === 'days' ? p.days : f === 'overtimeHours' ? p.overtimeHours : p[f];
      const d = Math.round((is - was) * 100) / 100;
      if (d) figures[f] = d;
    }
    const same = Math.abs(difference) <= sameUpTo;
    rows.push({ state: same ? 'same' : 'different', now: p, old: o, by, difference, figures, why: same ? [] : compareReasons(figures, difference) });
  }
  for (const p of now) if (!taken.has(p.id)) rows.push({ state: 'onlyNew', now: p, old: null, by: null, difference: null, figures: {}, why: ['not on the old sheet'] });

  const totals = { old: 0, now: 0, difference: 0, same: 0, different: 0, onlyNew: 0, onlyOld: 0 };
  for (const r of rows) { totals[r.state] += 1; totals.old += r.old?.net ?? 0; totals.now += r.now?.net ?? 0; }
  totals.difference = totals.now - totals.old;
  return { rows, totals };
}
