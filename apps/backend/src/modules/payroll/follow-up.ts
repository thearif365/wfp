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

type EntryRow = Prisma.AttendanceEntryGetPayload<{ include: { status: true; day: { select: { status: true } }; medical: { select: { dates: true } } } }>;

/** An attendance entry as laborPay reads it. */
export function entryFor(x: EntryRow | undefined): PayDayIn['entry'] {
  if (!x) return null;
  const date = iso(x.date);
  const medicalPaid = !!x.medical && (x.medical.dates as unknown as MedicalDate[]).some((m) => m.date === date && m.paid);
  return { state: x.day.status === 'submitted' ? 'submitted' : 'draft', code: x.status.code, meaning: x.status.meaning as StatusMeaning, hours: Number(x.hours), overtime: Number(x.overtime), overtimeStatus: x.overtimeStatus as OvertimeStatus, medicalPaid };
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
  const entries = await tx.attendanceEntry.findMany({
    where: { employeeId: { in: usable.map((x) => x.employeeId) }, date: { gte: from, lte: to } },
    include: { status: true, day: { select: { status: true } }, medical: { select: { dates: true } } },
  });
  const entryOf = new Map(entries.map((x) => [`${x.employeeId} ${iso(x.date)}`, x]));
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
