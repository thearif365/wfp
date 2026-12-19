import { can, formatDate, hasRight, meaningOf } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { loadAccess } from '../../services/access';
import type { SearchProvider } from '../../services/search';
import { listHolidays } from './holidays.service';
import { listStatuses } from './statuses.service';

const allowed = (ctx: AuthCtx) => ctx.role !== 'platform_owner';
/** The same people who have the two pages in their menu. */
const maySee = async (tx: Tx, ctx: AuthCtx) => { const a = await loadAccess(tx, ctx, { switchedOff: true }); return ctx.role === 'company_owner' || hasRight(a, 'rules.change') || can(a, 'payroll'); };
const fits = (q: string, ...words: (string | null)[]) => words.filter(Boolean).join(' ').toLowerCase().includes(q.toLowerCase());

/** Public holidays and attendance statuses by name, also in Urdu. */
export const calendarSearch: SearchProvider[] = [
  { type: 'holiday', allowed, search: async (tx, ctx, q, limit) => {
    if (!(await maySee(tx, ctx))) return [];
    const { rows, today } = await listHolidays(tx, ctx);
    const hits = rows.filter((r) => fits(q.text, r.name, r.nameUr));
    return [...hits.filter((r) => r.to >= today), ...hits.filter((r) => r.to < today).reverse()].slice(0, limit)
      .map((r) => ({ type: 'holiday', typeLabel: 'Public holiday', icon: 'Calendar', id: r.id, title: r.name, subtitle: `${formatDate(r.from, 'DD MMM YYYY')} · ${r.place}`, link: `/holidays?open=${r.id}` }));
  } },
  { type: 'attendance_status', allowed, search: async (tx, ctx, q, limit) => (!(await maySee(tx, ctx)) ? [] : (await listStatuses(tx, ctx)).rows.filter((r) => fits(q.text, r.name, r.nameUr, r.code)).slice(0, limit)
    .map((r) => ({ type: 'attendance_status', typeLabel: 'Attendance status', icon: 'ClipboardCheck', id: r.id, title: r.name, subtitle: `${r.code} · ${meaningOf(r.meaning)!.label}`, link: `/attendance-statuses?open=${r.id}` }))) },
];
