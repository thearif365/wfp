import type { PublicHoliday } from '@prisma/client';
import { formatDate, type Holiday, type HolidayPay } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { audit } from '../../services/audit';
import { badRequest, forbidden, inUse, notFound } from '../../utils/errors';
import { usedDay } from '../payroll/locks';
import { checkDate, iso, toDate } from '../employees/employees.service';
import { lockRules, placesOf, type Place } from '../rules/rules.service';

/**
 * Public holidays, for the whole company, a project or a site. The closest one counts (shared/holidays.ts).
 * See: whoever sees attendance, payroll or the rules, for the places of their own sites. Change: "Change HR rules" at every site it counts for;
 * a day before today also needs "Back-dating".
 * A holiday on a day an approved payroll paid at that place cannot be added, changed or removed (payroll/locks.ts).
 */
export interface HolidayInput { name: string; nameUr?: string | null; from: string; to: string; scope: 'company' | 'project' | 'site'; scopeId?: string | null; labor: HolidayPay; staff: HolidayPay; expected: boolean }

type View = Awaited<ReturnType<typeof placesOf>>;
export const toHoliday = (r: PublicHoliday): Holiday => ({
  id: r.id, name: r.name, nameUr: r.nameUr, from: iso(r.fromDate), to: iso(r.toDate), projectId: r.projectId, siteId: r.siteId, labor: r.labor as HolidayPay, staff: r.staff as HolidayPay, expected: r.expected,
});
const placeOf = (v: View, r: { projectId: string | null; siteId: string | null }) => (r.siteId ? v.places.find((p) => p.id === r.siteId) : r.projectId ? v.projects.find((p) => p.id === r.projectId) : v.company);
const look = (tx: Tx, ctx: AuthCtx) => placesOf(tx, ctx, ['payroll', 'attendance']);

/** All public holidays of the company, for `dayKind` from the shared package. Call inside withContext. */
export const loadHolidays = async (tx: Tx) => (await tx.publicHoliday.findMany({ orderBy: { fromDate: 'asc' } })).map(toHoliday);

export async function listHolidays(tx: Tx, ctx: AuthCtx) {
  const v = await look(tx, ctx);
  const show = (p: Place) => ({ id: p.id!, name: p.name, mayChange: p.mayChange });
  return {
    today: v.c.today, mayChangeCompany: v.company.mayChange,
    projects: v.projects.filter((p) => p.maySee).map(show),
    sites: v.places.filter((p) => p.maySee).map((p) => ({ ...show(p), projectId: v.sites.find((s) => s.id === p.id)!.projectId })),
    rows: (await loadHolidays(tx)).flatMap((h) => {
      const p = placeOf(v, h);
      return p?.maySee ? [{ ...h, scope: p.scope, place: p.name, mayChange: p.mayChange && (h.from >= v.c.today || p.backdate) }] : [];
    }),
  };
}

/** The place, the rights there, and the dates. */
function check(v: View, i: HolidayInput) {
  const place = i.scope === 'company' ? v.company : (i.scope === 'site' ? v.places : v.projects).find((p) => p.id === i.scopeId);
  if (!place?.maySee) throw badRequest(`Pick a ${i.scope} from the list.`);
  checkDate(i.from, 'the first day');
  checkDate(i.to, 'the last day');
  if (i.to < i.from) throw badRequest('The last day is before the first day.');
  if ((Date.parse(i.to) - Date.parse(i.from)) / 86_400_000 > 30) throw badRequest('A public holiday is at most 31 days long. Check the dates.');
  if (i.scope === 'company' && i.labor === 'none' && i.staff === 'none') throw badRequest('This is a working day for labor and for staff, so nobody has a holiday. Change one of them.');
  mayTouch(v, place, i.from);
  return place;
}
function mayTouch(v: View, p: Place, from: string) {
  if (!p.mayChange) throw forbidden(p.scope === 'company' ? 'A holiday for the whole company needs the right Change HR rules at every site.' : `You cannot change holidays for ${p.name}.`);
  if (from < v.c.today && !p.backdate) throw forbidden('You cannot change a holiday before today. Ask your administrator to give you Back-dating.');
}

const ids = (p: Place) => ({ projectId: p.scope === 'project' ? p.id : null, siteId: p.scope === 'site' ? p.id : null });
/** Two holidays of the same place on one day: which one is paid how would be open. */
async function free(tx: Tx, v: View, i: HolidayInput, p: Place, id?: string) {
  const other = await tx.publicHoliday.findFirst({ where: { ...ids(p), ...(id ? { id: { not: id } } : {}), fromDate: { lte: toDate(i.to) }, toDate: { gte: toDate(i.from) } } });
  if (other) throw badRequest(`${i.name}: ${other.name} is already on ${formatDate(iso(other.fromDate), String(v.c.settings.dateFormat))} for the same place. Change that one instead.`);
}
/** Refused when an approved payroll paid any day of it at the place. */
async function notPaid(tx: Tx, v: View, from: string, to: string, p: Place) {
  const used = await usedDay(tx, { from, to, ...(p.scope === 'site' ? { siteId: p.id } : p.scope === 'project' ? { projectId: p.id } : {}) });
  if (used) throw inUse(`Payroll ${used.number} has paid ${formatDate(used.date, String(v.c.settings.dateFormat))} already. A holiday cannot change a day that is paid.`);
}
const data = (i: HolidayInput, p: Place) => ({ name: i.name, nameUr: i.nameUr || null, fromDate: toDate(i.from), toDate: toDate(i.to), ...ids(p), labor: i.labor, staff: i.staff, expected: i.expected });
const forLog = (h: Holiday, p: Place) => ({ name: h.name, nameUr: h.nameUr, for: p.name, from: h.from, to: h.to, labor: h.labor, staff: h.staff, expected: h.expected });
const logSite = (p: Place) => (p.scope === 'site' ? p.id! : undefined);

/** One or many at once (the holidays of a year): all or none. */
export async function addHolidays(tx: Tx, ctx: AuthCtx, list: HolidayInput[]) {
  await lockRules(tx, ctx);
  const v = await look(tx, ctx);
  const made: string[] = [];
  for (const i of list) {
    const p = check(v, i);
    await free(tx, v, i, p);
    await notPaid(tx, v, i.from, i.to, p);
    const row = toHoliday(await tx.publicHoliday.create({ data: { tenantId: ctx.tenantId!, ...data(i, p) } }));
    await audit(tx, ctx, { action: 'create', entity: 'public_holiday', recordId: row.id, siteId: logSite(p), after: forLog(row, p) });
    made.push(row.id);
  }
  return { ids: made };
}

async function open(tx: Tx, ctx: AuthCtx, id: string) {
  await lockRules(tx, ctx);
  const v = await look(tx, ctx);
  const row = await tx.publicHoliday.findUnique({ where: { id } });
  const place = row && placeOf(v, row);
  if (!row || !place?.maySee) throw notFound('Holiday');
  const before = toHoliday(row);
  mayTouch(v, place, before.from);
  return { v, before, place };
}

export async function changeHoliday(tx: Tx, ctx: AuthCtx, id: string, i: HolidayInput) {
  const { v, before, place } = await open(tx, ctx, id);
  const p = check(v, i);
  await free(tx, v, i, p, id);
  // Only its name changes: the payrolls are not touched.
  const sameDays = before.from === i.from && before.to === i.to && place.id === p.id && before.labor === i.labor && before.staff === i.staff && before.expected === i.expected;
  if (!sameDays) { await notPaid(tx, v, before.from, before.to, place); await notPaid(tx, v, i.from, i.to, p); }
  const row = toHoliday(await tx.publicHoliday.update({ where: { id }, data: data(i, p) }));
  await audit(tx, ctx, { action: 'update', entity: 'public_holiday', recordId: id, siteId: logSite(place), before: forLog(before, place), after: forLog(row, p) });
  return { id };
}

export async function removeHoliday(tx: Tx, ctx: AuthCtx, id: string) {
  const { v, before, place } = await open(tx, ctx, id);
  await notPaid(tx, v, before.from, before.to, place);
  await tx.publicHoliday.delete({ where: { id } });
  await audit(tx, ctx, { action: 'delete', entity: 'public_holiday', recordId: id, siteId: logSite(place), before: forLog(before, place) });
}
