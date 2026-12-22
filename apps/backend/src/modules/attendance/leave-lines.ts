import type { LeaveDate, MedicalDate } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { audit } from '../../services/audit';
import type { Member } from '../../services/access';
import { members, notify } from '../../services/notify';
import { can, hasRight } from '@wfp/shared';

/**
 * Register lines written by approved leave (attendance_entries.leave_id) or medical leave (medical_id). The rule leave.fixed says
 * whether the timekeeper may change them; people who may change leave (or medical leave) always may. A changed or removed line makes
 * the leave shorter by that day.
 */
export const ON_LEAVE = (name: string, medical?: boolean) =>
  medical ? `${name} is on medical leave on this day. Ask HR to change the medical leave.` : `${name} is on leave on this day. Ask HR to change the leave.`;

/** The leave a register line belongs to, if any. */
export interface Held { leaveId?: string | null; medicalId?: string | null; date: string }
export const heldBy = (e: { leaveId: string | null; medicalId: string | null } | undefined, date: string): Held | null =>
  e?.leaveId || e?.medicalId ? { leaveId: e.leaveId, medicalId: e.medicalId, date } : null;
/** Taking the line away from its leave. */
export const NOT_HELD = { leaveId: null, medicalId: null } as const;

/** The register changed these days of leave: each leave loses them. Call it after the change is saved. */
export async function leaveShortened(tx: Tx, ctx: AuthCtx, lines: Held[], how: string) {
  const group = (key: 'leaveId' | 'medicalId') => {
    const out = new Map<string, string[]>();
    for (const l of lines) { const id = l[key]; if (id) out.set(id, [...(out.get(id) ?? []), l.date]); }
    return out;
  };
  let all: Member[] | null = null;
  const tell = async (medical: boolean, t: { id: string; siteId: string; status: string; employee: { name: string } }, siteName: string, dates: string[]) => {
    all ??= await members(tx, ctx.tenantId!);
    const [area, right] = medical ? ['medical', 'medical.approve'] as const : ['leave', 'leave.approve'] as const;
    const hr = all.filter((m) => can(m.access, area, 'view', t.siteId) && hasRight(m.access, right, t.siteId));
    await notify(tx, ctx.tenantId!, hr, {
      kind: 'leave.shortened', siteId: t.siteId, link: `/${medical ? 'medical-leave' : 'leave'}?status=${t.status}&open=${t.id}`,
      data: { employee: t.employee.name, site: siteName, by: ctx.name, medical, dates, date: dates[0] },
    }, ctx.userId);
  };
  for (const [id, dates] of group('leaveId')) {
    await tx.$queryRaw`SELECT id FROM leave_requests WHERE id = ${id}::uuid FOR UPDATE`;
    const t = await tx.leaveRequest.findUnique({ where: { id }, include: { employee: true, site: true } });
    if (!t) continue;
    const all = t.dates as unknown as LeaveDate[], gone = all.filter((d) => dates.includes(d.date)), kept = all.filter((d) => !dates.includes(d.date));
    if (!gone.length) continue;
    const unpaid = gone.filter((d) => !d.paid).length;
    await tx.leaveRequest.update({ where: { id }, data: { dates: kept as never, days: { decrement: gone.length }, unpaidDays: { decrement: unpaid } } });
    await audit(tx, ctx, {
      action: 'shorten', entity: 'leave', recordId: id, siteId: t.siteId,
      before: { days: Number(t.days) }, after: { employee: t.employee.number, name: t.employee.name, days: Number(t.days) - gone.length, dates: gone.map((d) => d.date), how },
    });
    await tell(false, t, t.site.name, gone.map((d) => d.date));
  }
  for (const [id, dates] of group('medicalId')) {
    await tx.$queryRaw`SELECT id FROM medical_leaves WHERE id = ${id}::uuid FOR UPDATE`;
    const t = await tx.medicalLeave.findUnique({ where: { id }, include: { employee: true, site: true } });
    if (!t) continue;
    const all = t.dates as unknown as MedicalDate[], gone = all.filter((d) => dates.includes(d.date)), kept = all.filter((d) => !dates.includes(d.date));
    if (!gone.length) continue;
    await tx.medicalLeave.update({ where: { id }, data: { dates: kept as never, days: { decrement: gone.length }, paidDays: { decrement: gone.filter((d) => d.paid).length } } });
    await audit(tx, ctx, {
      action: 'shorten', entity: 'medical', recordId: id, siteId: t.siteId,
      before: { days: Number(t.days) }, after: { employee: t.employee.number, name: t.employee.name, days: Number(t.days) - gone.length, dates: gone.map((d) => d.date), how },
    });
    await tell(true, t, t.site.name, gone.map((d) => d.date));
  }
}
