import { CATEGORY_LABELS, can, cnicDigits, hasRight, importLabel, PAY_LABELS, readDate, type EmployeeCategory, type ImportKey, type ImportRow } from '@wfp/shared';
import { randomUUID } from 'node:crypto';
import { Prisma, type ListItem } from '@prisma/client';
import type { Tx } from '../../db/prisma';
import { withContext } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan } from '../../services/access';
import { audit } from '../../services/audit';
import { AppError } from '../../utils/errors';
import { added } from './employees.schemas';
import { checkCnic, again, context, homeOf, insertEmployee, type NewEmployee } from './employees.service';

/**
 * Adding many people from an Excel sheet. Checking really adds everybody, with the same code as the form, and then takes it all back:
 * what the check screen says is what saving does. Saving is all or nothing.
 * Messages never repeat a name from another site: a site this person may not see is "not in your list", like one that does not exist.
 */
export interface ImportInput { category: EmployeeCategory; siteId?: string | null; rows: ImportRow[]; save: boolean }
export interface ImportedRow { row: number; problems: string[]; warnings: string[]; number: string | null }
class TakeBack extends Error {}

const low = (s: string | null | undefined) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const BROKEN = /^#(REF!|N\/A|VALUE!|NAME\?|DIV\/0!|NUM!|NULL!)/;
const SHORTENED = /^\d(\.\d+)?E\+?\d+$/i;

export async function importEmployees(ctx: AuthCtx, i: ImportInput): Promise<{ saved: number; rows: ImportedRow[] }> {
  let rows: ImportedRow[] = [];
  try {
    await withContext(ctx, async (tx) => {
      rows = await addAll(tx, ctx, i);
      if (!i.save || rows.some((r) => r.problems.length)) throw new TakeBack();
      await audit(tx, ctx, { action: 'create', entity: 'employee_import', after: { category: i.category, people: rows.length } });
    }, { timeout: 180_000 });
  } catch (e) {
    if (!(e instanceof TakeBack)) throw e;
    return { saved: 0, rows: rows.map((r) => ({ ...r, number: null })) };
  }
  return { saved: rows.length, rows };
}

async function addAll(tx: Tx, ctx: AuthCtx, i: ImportInput): Promise<ImportedRow[]> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'employees', 'edit');
  const word = CATEGORY_LABELS[i.category].toLowerCase(), label = (k: ImportKey) => importLabel(k, i.category);
  const list = await tx.listItem.findMany({ where: { kind: { in: ['designation', 'department', 'payment_method'] }, isActive: true } });
  const open = new Set(c.access.sites.filter((s) => can(c.access, 'employees', 'edit', s.id)).map((s) => s.id));
  const sites = (await tx.site.findMany({ where: { isActive: true } })).filter((s) => open.has(s.id));
  const known = await sameNames(tx, c.access, c.today, i);

  const results = i.rows.map((r): ImportedRow => ({ row: r.row, problems: [], warnings: [], number: null }));
  const ready: { at: number; data: NewEmployee }[] = [];
  const seen = { cnic: new Map<string, number>(), number: new Map<string, number>(), name: new Map<string, number>() };

  for (const [at, r] of i.rows.entries()) {
    const { problems, warnings } = results[at]!;
    for (const [k, v] of Object.entries(r) as [ImportKey, unknown][]) {
      if (typeof v !== 'string') continue;
      if (BROKEN.test(v)) problems.push(`${label(k)}: Excel shows an error in this cell.`);
      else if (SHORTENED.test(v) && (k === 'cnic' || k === 'accountNumber' || k === 'phone')) problems.push(`${label(k)}: Excel shortened this number. Make the cell Text and type it again.`);
    }
    /** Picks by name or code. */
    const pick = <T extends { id: string; name: string; code: string }>(k: ImportKey, from: T[]): T | undefined => {
      const typed = low(r[k]);
      if (!typed) return undefined;
      const byCode = from.filter((x) => low(x.code) === typed), hits = byCode.length ? byCode : from.filter((x) => low(x.name) === typed);
      if (!hits.length) problems.push(`${label(k)}: not in ${k === 'site' ? 'your list of sites' : 'the list'}.`);
      if (hits.length > 1) problems.push(`${label(k)}: two have this name. Type the code instead.`);
      return hits.length === 1 ? hits[0] : undefined;
    };
    const of = (kind: string) => list.filter((l) => l.kind === kind);
    const designation = pick('designation', of('designation'));
    if (!r.designation) problems.push('Designation: missing.');
    else if (designation && !fits(designation, i.category)) problems.push(`Designation: this one is not for ${word}.`);
    const department = pick('department', of('department')), method = pick('paymentMethod', of('payment_method'));
    const site = r.site ? pick('site', sites) : sites.find((s) => s.id === i.siteId);
    if (!r.site && !site) problems.push('Site: missing.');
    const joined = r.joiningDate ? readDate(r.joiningDate, String(c.settings.dateFormat)) : null;
    if (!joined) problems.push(r.joiningDate ? `Joining date: not a date. Type it like ${c.settings.dateFormat}.` : 'Joining date: missing.');
    if (!r.name) problems.push('Full name: missing.');

    const seesPay = !!site && hasRight(c.access, 'wages.view', site.id);
    if (site && !seesPay && (r.pay || r.paymentMethod || r.bankName || r.accountTitle || r.accountNumber)) {
      problems.push('You cannot see wages at this site. Leave the wage and bank columns empty; HR fills them in.');
    } else if (site && !r.pay && hasRight(c.access, 'wages.change', site.id)) warnings.push(`No ${PAY_LABELS[i.category].toLowerCase()} yet.`);

    // The same person twice in this sheet, or here already without a CNIC to tell.
    const cnic = r.cnic ? cnicDigits(r.cnic) : null, who = `${low(r.name)}|${low(r.fatherName)}`;
    const before = (m: Map<string, number>, key: string | null | undefined) => { if (!key) return undefined; const first = m.get(key); if (first === undefined) m.set(key, r.row); return first; };
    const sameCnic = before(seen.cnic, cnic), sameNumber = before(seen.number, low(r.number)), sameName = before(seen.name, r.name && who);
    if (sameCnic) problems.push(`CNIC: the same as in row ${sameCnic}.`);
    if (sameNumber) problems.push(`Employee number: the same as in row ${sameNumber}.`);
    if (!cnic && sameName) warnings.push(`Same name and father's name as row ${sameName}.`);
    const there = known.get(who);
    if (there && (!cnic || !there.cnic)) warnings.push(`Someone with this name is already here: ${there.number}.`);

    const phone = r.phone && /^3\d{9}$/.test(r.phone) ? `0${r.phone}` : r.phone; // Excel drops the first 0
    const parsed = added.safeParse({
      ...r, phone, category: i.category, designationId: designation?.id, departmentId: department?.id, siteId: site?.id, paymentMethodId: method?.id, joiningDate: joined ?? '', pay: r.pay ?? null,
    });
    if (!parsed.success) {
      const own = new Set<unknown>(['designationId', 'departmentId', 'siteId', 'paymentMethodId', 'joiningDate', ...(r.name ? [] : ['name'])]); // said above
      for (const issue of parsed.error.issues) if (!own.has(issue.path[0])) problems.push(`${label(issue.path[0] as ImportKey)}: ${issue.message.replace(/^[^:]*: /, '')}.`);
    } else if (!problems.length) ready.push({ at, data: parsed.data });
    // A row that is right has its CNIC checked when it is added. Check it here too, so one look shows everything wrong in a row.
    if (problems.length && !problems.some((p) => p.startsWith(label('cnic')))) {
      try { await checkCnic(tx, c, i.category, r.cnic, joined ?? c.today); } catch (err) {
        if (!(err instanceof AppError)) throw err;
        problems.push(err.message);
      }
    }
  }

  // Numbers typed by hand first, so an automatic number steps over them wherever they stand in the sheet.
  const order = [...ready.filter((x) => x.data.number), ...ready.filter((x) => !x.data.number)];
  for (const { at, data } of order) {
    const out = results[at]!;
    await tx.$executeRawUnsafe('SAVEPOINT one_person');
    try {
      // A check does not take real numbers: it would keep everyone else who adds a person waiting until it ends.
      const e = await insertEmployee(tx, ctx, c, i.save ? data : { ...data, number: data.number ?? randomUUID() });
      out.number = e.number;
      if (i.save) await audit(tx, ctx, { action: 'create', entity: 'employee', recordId: e.id, siteId: data.siteId, after: await again(tx, c, e.id) });
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT one_person');
      out.problems.push(err.message);
    }
  }
  return results;
}

function fits(l: ListItem, category: EmployeeCategory) {
  const usedFor = (l.extra as { category?: string } | null)?.category;
  return !usedFor || usedFor === 'both' || usedFor === category;
}

/** People of this category, still working, whose name and father's name are in the sheet, at sites the reader may see. */
async function sameNames(tx: Tx, access: Parameters<typeof can>[0], today: string, i: ImportInput) {
  const names = [...new Set(i.rows.map((r) => low(r.name)).filter(Boolean))];
  if (!names.length) return new Map<string, { number: string; cnic: string | null }>();
  const ids = (await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM employees WHERE category = ${i.category} AND leaving_date IS NULL AND lower(regexp_replace(trim(name), '\\s+', ' ', 'g')) IN (${Prisma.join(names)})`).map((r) => r.id);
  const found = await tx.employee.findMany({ where: { id: { in: ids } }, include: { assignments: true } });
  return new Map(found.filter((e) => can(access, 'employees', 'view', homeOf(e.assignments, today).siteId)).map((e) => [`${low(e.name)}|${low(e.fatherName)}`, { number: e.number, cnic: e.cnic }]));
}
