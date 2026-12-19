import { useQuery } from '@tanstack/react-query';
import {
  addDays, asked, can, hasRight, payPeriod, ruleFor, scopeOf,
  type DatedRule, type EmployeeCategory, type Me, type RuleBefore, type RuleDef, type RuleField, type RuleScope, type RuleStatus, type RuleValue, type RuleWho,
} from '@wfp/shared';
import { get } from './api';

export interface RuleRow extends DatedRule {
  scope: RuleScope; place: string; before: RuleBefore; status: RuleStatus; reason: string; note: string | null;
  /** The old value coming back after a temporary rule. */
  resumed: boolean; by: string; at: string; decidedBy: string | null; mayChange: boolean;
}
export interface RulePlace { id: string; name: string; mayChange: boolean }
export interface RuleBook { today: string; mayChangeCompany: boolean; projects: RulePlace[]; sites: (RulePlace & { isActive: boolean; projectId: string | null })[]; rows: RuleRow[] }

export const RULES_URL = '/api/v1/rules';
export const useRules = () => useQuery({ queryKey: ['rules'], queryFn: () => get<RuleBook>(RULES_URL) });
/** Who may open the rules: whoever may change them, or see the payroll. */
export const maySeeRules = (me: Me) => me.role !== 'platform_owner' && (me.role === 'company_owner' || hasRight(me, 'rules.change') || can(me, 'payroll'));

export const FOR_WORDS: Record<EmployeeCategory, string> = { labor: 'Labor only', staff: 'Staff only' };
export const SCOPE_WORDS: Record<RuleScope, string> = { company: 'The whole company', project: 'One project', site: 'One site', employee: 'One person' };

export const inForce = (rows: RuleRow[]) => rows.filter((r) => r.status === 'active');
export const atSite = (b: RuleBook, siteId: string): Omit<RuleWho, 'category'> => (siteId ? { siteId, projectId: b.sites.find((s) => s.id === siteId)?.projectId } : {});

/** Where a row stands on a day, in one word. */
export function rowState(r: RuleRow, today: string): { text: string; tone: 'ok' | 'neutral' | 'warn'; live: boolean } {
  if (r.status === 'pending') return { text: 'Waiting', tone: 'warn', live: true };
  if (r.status !== 'active') return { text: r.status === 'replaced' ? 'Replaced' : r.status === 'refused' ? 'Refused' : 'Removed', tone: 'neutral', live: false };
  if (r.from > today) return { text: 'Planned', tone: 'neutral', live: true };
  return r.to && r.to < today ? { text: 'Ended', tone: 'neutral', live: false } : { text: 'In force', tone: 'ok', live: true };
}

/** The next day on which the value changes for somebody, and what it becomes. */
export function nextChange(rows: RuleRow[], key: string, who: RuleWho, today: string) {
  const own = inForce(rows).filter((r) => r.key === key);
  const now = JSON.stringify(ruleFor(own, key, who, today).value);
  const days = [...new Set(own.flatMap((r) => [r.from, ...(r.to ? [addDays(r.to, 1)] : [])]))].filter((d) => d > today).sort();
  for (const from of days) {
    const { value } = ruleFor(own, key, who, from);
    if (JSON.stringify(value) !== now) return { from, value };
  }
  return null;
}

/** Stronger rules that go on counting when this one is set. */
export function stayAsTheyAre(b: RuleBook, key: string, scope: RuleScope, scopeId: string, category: EmployeeCategory | '', date: string) {
  return inForce(b.rows).filter((r) => {
    if (r.key !== key || (r.to && r.to < date) || (category && r.category && r.category !== category)) return false;
    const s = scopeOf(r);
    if (s === scope && (r.siteId ?? r.projectId ?? r.employeeId ?? '') === scopeId) return !category && !!r.category; // labor's own value wins over one for everybody
    if (scope === 'company') return s !== 'company';
    return scope === 'project' && s === 'site' && b.sites.find((x) => x.id === r.siteId)?.projectId === scopeId;
  });
}

// ---- The form ----

/** What is in the boxes: text for numbers and days of the month, so half-typed answers stay as typed. */
export type Draft = Record<string, string | boolean | number[]>;
export const toDraft = (d: RuleDef, v: RuleValue): Draft => Object.fromEntries(d.fields.map((f) => [f.key, boxOf(f, v[f.key])]));
function boxOf(f: RuleField, x: RuleValue[string] | undefined): Draft[string] {
  if (f.type === 'yesno') return x === true;
  if (f.type === 'days') return Array.isArray(x) ? x : [];
  if (Array.isArray(x)) return x.join(', ');
  return x === undefined ? (f.type === 'choice' ? f.options![0]!.value : '') : String(x);
}
export const askedFields = (d: RuleDef, v: Draft) => d.fields.filter((f) => asked(f, v as RuleValue));

/** The first day to offer: today, or for a rule read once for a pay period the first day of the next one. */
export function firstDay(b: RuleBook, d: RuleDef): string {
  if (d.timing === 'day') return b.today;
  const category = d.category ?? 'staff';
  const schedule = ruleFor(inForce(b.rows), `${category}.schedule`, { category }, b.today).value;
  return addDays(payPeriod(schedule, b.today).to, 1);
}
