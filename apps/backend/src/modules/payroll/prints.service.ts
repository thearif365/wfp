import { BASIC_CODES, fromCents, hasRight, toCents, type EmployeeCategory, type PayrollLineRow, type PayrollPrint, type PayrollSiteSum, type PayrollSummary } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan } from '../../services/access';
import { badRequest } from '../../utils/errors';
import { context, iso, toDate } from '../employees/employees.service';
import { findRun, itemRow, mayAt } from './runs.service';

/**
 * What the wage register, the wage slips and the payment register of one payroll print: every person with the lines of the sum.
 * How each worker is paid (bank, account) only where the reader may see wages at that worker's site.
 */
export async function printRun(tx: Tx, ctx: AuthCtx, id: string): Promise<PayrollPrint> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'view');
  const { run } = await findRun(tx, c, id, 'view');
  const items = await tx.payrollItem.findMany({
    where: { runId: id }, include: { lines: { orderBy: { sort: 'asc' } }, employee: { select: { fatherName: true, cnic: true, bankName: true, accountTitle: true, accountNumber: true, paymentMethodId: true } } },
    orderBy: [{ siteName: 'asc' }, { employeeNumber: 'asc' }],
  });
  const methods = new Map((await tx.listItem.findMany({ where: { id: { in: items.flatMap((i) => (i.employee.paymentMethodId ? [i.employee.paymentMethodId] : [])) } }, select: { id: true, name: true } })).map((m) => [m.id, m.name]));
  return {
    run: {
      id: run.id, number: run.number, category: run.category as EmployeeCategory, from: iso(run.periodFrom), to: iso(run.periodTo), scope: run.scope as PayrollPrint['run']['scope'],
      place: run.site ? { id: run.site.id, name: run.site.name } : run.project ? { id: run.project.id, name: run.project.name } : null,
      status: run.status as PayrollPrint['run']['status'], blocking: 0, people: run.people,
      gross: Number(run.gross), deductions: Number(run.deductions), advances: Number(run.advances), net: Number(run.net),
      calculatedAt: run.calculatedAt.toISOString(), calculatedBy: run.calculatedBy,
      approvedBy: run.approvedBy, approvedAt: run.approvedAt?.toISOString() ?? null, finalizedAt: run.finalizedAt?.toISOString() ?? null, reverseReason: run.reverseReason,
    },
    items: items.map((x) => ({
      ...itemRow(x), fatherName: x.employee.fatherName, cnic: x.employee.cnic, active: x.active,
      lines: x.lines.map((l): PayrollLineRow => ({ kind: l.kind as PayrollLineRow['kind'], code: l.code, label: l.label, quantity: l.quantity === null ? null : Number(l.quantity), rate: l.rate === null ? null : Number(l.rate), amount: Number(l.amount) })),
      payment: hasRight(c.access, 'wages.view', x.siteId)
        ? { method: x.employee.paymentMethodId ? methods.get(x.employee.paymentMethodId) ?? null : null, bank: x.employee.bankName, title: x.employee.accountTitle, account: x.employee.accountNumber }
        : null,
    })),
  };
}

const BASIC = BASIC_CODES;

/**
 * Finalized and paid payrolls whose period ends between `from` and `to`, summed per site for the accountant. Each day's pay and
 * overtime goes to the site worked that day; allowances, one-off amounts, deductions, advances and rounding to the site that paid the
 * worker. The rows add up to the payrolls' totals. Only sites where the reader may see payroll. No category: labor and staff, a row for each at a site.
 */
export async function payrollSummary(tx: Tx, ctx: AuthCtx, q: { category?: EmployeeCategory; from: string; to: string }): Promise<PayrollSummary> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'view');
  if (q.from > q.to) throw badRequest('The first day must not be after the last day.');
  const items = await tx.payrollItem.findMany({
    where: { active: true, run: { ...(q.category ? { category: q.category } : {}), status: { in: ['finalized', 'paid'] }, periodTo: { gte: toDate(q.from), lte: toDate(q.to) } } },
    include: { run: { select: { category: true } }, lines: { select: { code: true, kind: true, amount: true } }, days: { select: { siteId: true, pay: true, overtimePay: true, part: true, overtime: true } } },
  });
  type Sum = Omit<PayrollSiteSum, 'project' | 'site' | 'category' | 'people'> & { people: Set<string>; runs: Set<string> };
  const zero = (): Sum => ({ people: new Set(), runs: new Set(), days: 0, overtimeHours: 0, basic: 0, overtime: 0, allowances: 0, gross: 0, deductions: 0, advances: 0, rounding: 0, net: 0 });
  const sums = new Map<string, Sum>(), at = (siteId: string, cat: EmployeeCategory) => { const k = `${siteId} ${cat}`; return sums.get(k) ?? sums.set(k, zero()).get(k)!; };
  const cents = (codes: string[]) => (x: typeof items[number]) => x.lines.filter((l) => l.kind === 'earning' && codes.includes(l.code)).reduce((s, l) => s + toCents(Number(l.amount)), 0);
  const basicOf = cents(BASIC), overtimeOf = cents(['overtime']);
  for (const x of items) {
    let basicLeft = basicOf(x), overtimeLeft = overtimeOf(x);
    for (const d of x.days) {
      if (!Number(d.pay) && !Number(d.overtimePay) && !Number(d.part)) continue;
      const s = at(d.siteId, x.run.category as EmployeeCategory), pay = toCents(Number(d.pay)), ot = toCents(Number(d.overtimePay));
      s.people.add(x.employeeId); s.runs.add(x.runId); s.days += Number(d.part); s.overtimeHours += Number(d.overtime);
      s.basic += pay; s.overtime += ot; s.gross += pay + ot; s.net += pay + ot;
      basicLeft -= pay; overtimeLeft -= ot;
    }
    // What the days do not cover (allowances, one-off amounts, a cent of rounding between days and lines) and what is taken off: the paying site.
    const s = at(x.siteId, x.run.category as EmployeeCategory), allowances = toCents(Number(x.gross)) - basicOf(x) - overtimeOf(x);
    s.people.add(x.employeeId); s.runs.add(x.runId);
    s.basic += basicLeft; s.overtime += overtimeLeft; s.allowances += allowances;
    s.gross += basicLeft + overtimeLeft + allowances;
    s.deductions += toCents(Number(x.deductions)); s.advances += toCents(Number(x.advances)); s.rounding += toCents(Number(x.rounding));
    s.net += basicLeft + overtimeLeft + allowances - toCents(Number(x.deductions)) - toCents(Number(x.advances)) + toCents(Number(x.rounding));
  }
  const keys = [...sums.keys()].map((k) => { const [siteId, cat] = k.split(' ') as [string, EmployeeCategory]; return { k, siteId, cat }; });
  const sites = new Map((await tx.site.findMany({ where: { id: { in: [...new Set(keys.map((x) => x.siteId))] } }, include: { project: true } })).map((s) => [s.id, s]));
  const seen = keys.filter((x) => sites.has(x.siteId) && mayAt(c, [x.siteId], 'view'));
  const order = (cat: EmployeeCategory) => (cat === 'labor' ? 0 : 1);
  const rows = seen.map(({ k, siteId, cat }): PayrollSiteSum => {
    const v = sums.get(k)!, s = sites.get(siteId)!;
    return {
      project: s.project && { id: s.project.id, code: s.project.code, name: s.project.name }, site: { id: s.id, code: s.code, name: s.name }, category: cat,
      people: v.people.size, days: Math.round(v.days * 100) / 100, overtimeHours: Math.round(v.overtimeHours * 100) / 100,
      basic: fromCents(v.basic), overtime: fromCents(v.overtime), allowances: fromCents(v.allowances), gross: fromCents(v.gross),
      deductions: fromCents(v.deductions), advances: fromCents(v.advances), rounding: fromCents(v.rounding), net: fromCents(v.net),
    };
  }).sort((a, b) => (a.project?.code ?? "").localeCompare(b.project?.code ?? "") || a.site.code.localeCompare(b.site.code) || order(a.category) - order(b.category));
  return { from: q.from, to: q.to, runs: new Set(seen.flatMap((x) => [...sums.get(x.k)!.runs])).size, rows };
}
