import type { Rule } from '@prisma/client';
import type { DatedRule, EmployeeCategory, RuleValue } from '@wfp/shared';
import type { Tx } from '../db/prisma';

const iso = (d: Date) => d.toISOString().slice(0, 10);
export const toDated = (r: Rule): DatedRule => ({
  id: r.id, key: r.key, category: r.category as EmployeeCategory | null, projectId: r.projectId, siteId: r.siteId, employeeId: r.employeeId,
  value: r.value as RuleValue, from: iso(r.fromDate), to: r.toDate && iso(r.toDate),
});

/**
 * The company's rules in force, for `ruleFor(rows, key, who, date)` from the shared package. Load once, ask as often as needed.
 * ATTENDANCE, LEAVE AND PAYROLL READ EVERY POLICY THROUGH THIS. Call inside withContext (row-level security picks the company).
 */
export async function loadRules(tx: Tx, keys?: string[]): Promise<DatedRule[]> {
  return (await tx.rule.findMany({ where: { status: 'active', ...(keys ? { key: { in: keys } } : {}) } })).map(toDated);
}
