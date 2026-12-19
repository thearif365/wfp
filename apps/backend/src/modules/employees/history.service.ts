import { can, formatCnic, hasRight } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { employeeFor } from './employees.service';

/**
 * The History tab: what happened to a person's record, in plain words, from the audit log (which cannot be changed).
 * Wages, bank details and documents show only to people with those rights; a site the reader may not see is "Another site".
 * LATER PHASES ADD THEIRS: attendance corrections, leave, payroll.
 */
export const HISTORY_KINDS = ['details', 'site', 'pay', 'document'] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];
export interface HistoryRow {
  id: string; at: string; by: string; kind: HistoryKind; text: string;
  /** Days and amounts are sent as they are; the screen writes them in the company's format. */
  changes: { label: string; from: string | null; to: string | null; as?: 'date' | 'money' }[];
}
type Data = Record<string, unknown>;
const LIMIT = 300;

const str = (v: unknown) => (v === null || v === undefined || v === '' ? null : typeof v === 'object' ? String((v as Data).name ?? '') || null : String(v));
const FIELDS: [string, string, 'date'?][] = [
  ['number', 'Number'], ['name', 'Name'], ['fatherName', "Father's name"], ['cnic', 'CNIC'], ['phone', 'Mobile'], ['address', 'Address'], ['designation', 'Designation'],
  ['department', 'Department'], ['joiningDate', 'Joined', 'date'], ['notes', 'Notes'],
];
const BANK: [string, string][] = [['paymentMethod', 'Paid by'], ['bankName', 'Bank or wallet'], ['accountTitle', 'Account title'], ['accountNumber', 'Account number']];

function compare(fields: [string, string, 'date'?][], before: Data, after: Data): HistoryRow['changes'] {
  return fields.filter(([k]) => k in before && k in after).map(([k, label, as]) => {
    const show = (v: unknown) => (k === 'cnic' ? formatCnic(str(v)) || null : str(v));
    return { label, from: show(before[k]), to: show(after[k]), ...(as ? { as } : {}) };
  }).filter((x) => x.from !== x.to);
}

export async function employeeHistory(tx: Tx, ctx: AuthCtx, id: string): Promise<HistoryRow[]> {
  const { c, siteId } = await employeeFor(tx, ctx, id, 'view');
  const seesPay = hasRight(c.access, 'wages.view', siteId), seesDocs = hasRight(c.access, 'documents.view', siteId);
  const siteName = new Map(c.access.sites.filter((s) => can(c.access, 'employees', 'view', s.id)).map((s) => [s.id, s.name]));
  const site = (v: unknown) => siteName.get(String(v)) ?? 'Another site';
  const logs = await tx.auditLog.findMany({
    where: { recordId: id, entity: { in: ['employee', 'transfer', ...(seesPay ? ['employee_pay'] : []), ...(seesDocs ? ['employee_document'] : [])] } },
    orderBy: { createdAt: 'desc' }, take: LIMIT,
  });
  const users = new Map((await tx.user.findMany({ where: { id: { in: [...new Set(logs.flatMap((l) => l.userId ?? []))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));

  return logs.flatMap((l) => {
    const b = (l.before ?? {}) as Data, a = (l.after ?? {}) as Data;
    const line = (kind: HistoryKind, text: string, changes: HistoryRow['changes'] = []): HistoryRow[] =>
      [{ id: String(l.id), at: l.createdAt.toISOString(), by: users.get(l.userId ?? '') ?? 'A former user', kind, text, changes }];
    const day = (label: string, v: unknown) => ({ label, from: null, to: str(v), as: 'date' as const });
    const plain = (label: string, v: unknown) => (str(v) ? [{ label, from: null, to: str(v) }] : []);

    if (l.entity === 'transfer') {
      const text = l.action === 'approve' ? (a.approval ? 'Moved to another site' : 'Transfer approved') : l.action === 'refuse' ? 'Transfer refused' : l.action === 'cancel' ? 'Transfer cancelled' : 'Transfer asked for';
      return line('site', text, [{ label: 'Site', from: site(a.fromSiteId), to: site(a.toSiteId) }, day('From', a.startDate), ...plain('Reason', a.reason), ...plain('Note', a.note)]);
    }
    if (l.entity === 'employee_pay') {
      if (l.action === 'delete') return line('pay', 'Wage removed', [{ label: 'Amount', from: null, to: str(b.amount), as: 'money' }, day('Started', b.fromDate)]);
      return line('pay', l.before ? 'Wage changed' : 'Wage set', [{ label: 'Amount', from: str(b.amount), to: str(a.amount), as: 'money' }, day('From', a.fromDate), ...plain('Reason', a.reason)]);
    }
    if (l.entity === 'employee_document') {
      const d = l.action === 'delete' ? b : a;
      if (l.action === 'update') return line('document', `Document corrected: ${str(a.document) ?? str(b.document)}`, compare([['document', 'Type'], ['validUntil', 'Valid until', 'date'], ['note', 'Note']], b, a));
      return line('document', `Document ${l.action === 'delete' ? 'removed' : 'added'}: ${str(d.document)}`, d.validUntil ? [day('Valid until', d.validUntil)] : []);
    }
    if (l.action === 'create') {
      const pay = a.pay as Data | null | undefined;
      return line('details', 'Record made', [
        day('Joined', a.joiningDate), { label: 'Site', from: null, to: site((a.site as Data | undefined)?.id) }, ...plain('Designation', a.designation),
        ...(seesPay && pay ? [{ label: 'Wage', from: null, to: str(pay.amount), as: 'money' as const }] : []),
      ]);
    }
    if ('photo' in a && !('joiningDate' in a)) return line('details', a.photo === 'none' ? 'Photo removed' : a.photo === 'changed' ? 'Photo changed' : 'Photo added');
    if ('cameBack' in a) return line('site', 'Came back', [day('First day back', a.cameBack), { label: 'Site', from: null, to: site(a.siteId) }]);
    if (a.leavingDate && !('joiningDate' in a)) return line('site', 'Left work', [day('Last day', a.leavingDate), ...plain('Reason', a.leavingReason)]);
    // Nothing this reader may see changed (only bank details, for one): say nothing rather than hint at it.
    const changes = [...compare(FIELDS, b, a), ...(seesPay ? compare(BANK, b, a) : [])];
    return changes.length ? line('details', 'Details changed', changes) : [];
  });
}
