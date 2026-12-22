import { parseSearch, type ParsedSearch, type SearchHit } from '@wfp/shared';
import type { Tx } from '../db/prisma';
import type { AuthCtx } from '../middleware/auth';
import { calendarSearch } from '../modules/calendar/calendar.search';
import { companySearch } from '../modules/company/company.search';
import { employeesSearch } from '../modules/employees/employees.search';
import { leaveSearch } from '../modules/leave/leave.search';
import { medicalSearch } from '../modules/medical/medical.search';
import { payrollSearch } from '../modules/payroll/payroll.search';
import { projectsSearch } from '../modules/projects/projects.search';
import { rulesSearch } from '../modules/rules/rules.search';
import { platformSearch } from '../modules/platform/platform.search';

/**
 * Universal search. Each module supplies providers; a provider decides whether the signed-in user may
 * search it (`allowed`) and returns up to `limit` hits for the parsed query (text, amount, date).
 *
 * EVERY NEW MODULE WITH RECORDS ADDS A PROVIDER (see employees.search.ts)
 * in `modules/<area>/<area>.search.ts` and lists it below.
 */
export interface SearchProvider {
  type: string;
  allowed: (ctx: AuthCtx) => boolean;
  search: (tx: Tx, ctx: AuthCtx, q: ParsedSearch, limit: number) => Promise<SearchHit[]>;
}

const PROVIDERS: SearchProvider[] = [...platformSearch, ...employeesSearch, ...projectsSearch, ...rulesSearch, ...calendarSearch, ...companySearch, ...leaveSearch, ...medicalSearch, ...payrollSearch];

/** Runs every allowed provider. Row-level security still applies inside each one. */
export async function universalSearch(tx: Tx, ctx: AuthCtx, raw: string, limit = 6): Promise<SearchHit[]> {
  const q = parseSearch(raw);
  if (!q.text) return [];
  const hits: SearchHit[] = [];
  for (const p of PROVIDERS) if (p.allowed(ctx)) hits.push(...(await p.search(tx, ctx, q, limit)));
  return hits;
}
