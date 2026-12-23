import { Prisma } from '@prisma/client';
import { addDays, formatDate, fromCents, laborPay, toCents, type LaborPayIn, type MedicalDate, type OvertimeStatus, type PayDayIn, type StatusMeaning } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { getSettings } from '../../services/settings';
import { iso, toDate } from '../employees/employees.service';

/**
 * A day already paid by a finalized payroll is never changed there (the database refuses it). When its attendance changes later
 * (a correction, leave or medical leave decided afterwards, a draft left out and submitted since), the difference is paid or taken
 * in the next payroll as a one-off amount (source "correction"), worked out from the copy the finalized item keeps of what it was
 * given: that day's rules and wage, not today's. Run when a payroll of these people is calculated, and when a correction is approved.
 */

/** An attendance entry with only what pay reads: its sheet state, status, hours, overtime and the dates of its medical leave. */
export interface EntryRow { employeeId: string; date: string; sheet: string; code: string; meaning: string; hours: number; overtime: number; overtimeStatus: string; medical: MedicalDate[] | null }

/**
 * The entries of these people from `from` to `to`, keyed "employeeId date". One SQL read with the joins in the database: Prisma
 * reading 60,000 entries with their status, sheet and medical leave took five seconds (the speed test), this takes a fraction.
 * It runs inside withContext like every other read, so row-level security keeps it to the company.
 */
export async function entriesOf(tx: Tx, ids: string[], from: string, to: string): Promise<Map<string, EntryRow>> {
  if (!ids.length) return new Map();
  const rows = await tx.$queryRaw<(Omit<EntryRow, 'hours' | 'overtime'> & { hours: Prisma.Decimal; overtime: Prisma.Decimal })[]>`
    SELECT e.employee_id::text AS "employeeId", to_char(e.date, 'YYYY-MM-DD') AS "date", d.status AS "sheet", s.code, s.meaning,
           e.hours, e.overtime, e.overtime_status AS "overtimeStatus", m.dates AS "medical"
      FROM attendance_entries e
      JOIN attendance_days d ON d.tenant_id = e.tenant_id AND d.id = e.day_id AND d.date = e.date
      JOIN attendance_statuses s ON s.tenant_id = e.tenant_id AND s.id = e.status_id
      LEFT JOIN medical_leaves m ON m.tenant_id = e.tenant_id AND m.id = e.medical_id
     WHERE e.employee_id = ANY(${ids}::uuid[]) AND e.date BETWEEN ${from}::date AND ${to}::date`;
  return new Map(rows.map((x) => [`${x.employeeId} ${x.date}`, { ...x, hours: Number(x.hours), overtime: Number(x.overtime) }]));
}

/** An attendance entry as laborPay reads it. */
export function entryFor(x: EntryRow | undefined): PayDayIn['entry'] {
  if (!x) return null;
  const medicalPaid = !!x.medical && x.medical.some((m) => m.date === x.date && m.paid);
  return { state: x.sheet === 'submitted' ? 'submitted' : 'draft', code: x.code, meaning: x.meaning as StatusMeaning, hours: x.hours, overtime: x.overtime, overtimeStatus: x.overtimeStatus as OvertimeStatus, medicalPaid };
}

/** What of an entry counts for pay, in a fixed order: the stored copy went through JSON and may differ in key order or empty fields. */
const entryKey = (e: PayDayIn['entry']) => (e ? [e.state, e.code, e.meaning, Number(e.hours), Number(e.overtime), e.overtimeStatus, !!e.medicalPaid].join('|') : '');

/** Earnings less deductions of the days and allowances only: no one-off amounts, advances or rounding. */
const earned = (input: LaborPayIn) => { const o = laborPay({ ...input, adjustments: [], advances: [] }); return toCents(o.gross) - toCents(o.deductions); };

/**
 * Brings the corrections of these people's finalized payrolls up to date. Returns how many one-off amounts it made or removed.
 * Each is dated the day after the corrected period, so the next payroll takes it (or a later one, once that is finalized).
 */
export async function followUpCorrections(tx: Tx, ctx: AuthCtx, employeeIds: string[]): Promise<number> {
  if (!employeeIds.length) return 0;
  const items = await tx.payrollItem.findMany({
    where: { employeeId: { in: employeeIds }, active: true, run: { status: { in: ['finalized', 'paid'] } } },
    include: { run: { select: { number: true } } }, orderBy: { periodFrom: 'asc' },
  });
  const usable = items.filter((x) => Array.isArray((x.input as unknown as LaborPayIn).days));
  if (!usable.length) return 0;
  const from = usable.reduce((m, x) => (x.periodFrom < m ? x.periodFrom : m), usable[0]!.periodFrom);
  const to = usable.reduce((m, x) => (x.periodTo > m ? x.periodTo : m), usable[0]!.periodTo);
  const entryOf = await entriesOf(tx, [...new Set(usable.map((x) => x.employeeId))], iso(from), iso(to));
  const earlier = await tx.payrollAdjustment.findMany({ where: { correctsItemId: { in: usable.map((x) => x.id) } } });
  const format = String((await getSettings(tx, ctx.tenantId!)).dateFormat ?? 'DD/MM/YYYY');
  let changes = 0;

  for (const item of usable) {
    const was = item.input as unknown as LaborPayIn;
    const now: LaborPayIn = { ...was, days: was.days.map((d) => ({ ...d, entry: entryFor(entryOf.get(`${item.employeeId} ${d.date}`)) })) };
    const changed = was.days.filter((d, i) => d.employed && entryKey(d.entry) !== entryKey(now.days[i]!.entry)).map((d) => d.date);
    const mine = earlier.filter((a) => a.correctsItemId === item.id);
    const used = mine.filter((a) => a.payrollItemId), waiting = mine.filter((a) => !a.payrollItemId);
    const paidSoFar = used.reduce((s, a) => s + (a.kind === 'earning' ? 1 : -1) * toCents(Number(a.amount)), 0);
    const need = earned(now) - earned(was) - paidSoFar;
    const same = waiting.length === 1 && (waiting[0]!.kind === 'earning' ? 1 : -1) * toCents(Number(waiting[0]!.amount)) === need;
    if (same || (!need && !waiting.length)) continue;
    if (waiting.length) { await tx.payrollAdjustment.deleteMany({ where: { id: { in: waiting.map((a) => a.id) } } }); changes += waiting.length; }
    if (!need) continue;
    const days = changed.map((d) => formatDate(d, format)).join(', ');
    await tx.payrollAdjustment.create({ data: {
      tenantId: ctx.tenantId!, employeeId: item.employeeId, kind: need > 0 ? 'earning' : 'deduction', amount: new Prisma.Decimal(fromCents(Math.abs(need))), forDate: toDate(addDays(iso(item.periodTo), 1)),
      reason: days ? `Correction of payroll ${item.run.number}: ${days}` : `Correction of payroll ${item.run.number} taken back`,
      source: 'correction', correctsItemId: item.id, madeBy: ctx.name, madeById: ctx.userId!,
    } });
    changes += 1;
  }
  return changes;
}
