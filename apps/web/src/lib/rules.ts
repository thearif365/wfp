import { useQuery } from '@tanstack/react-query';
import {
  addDays, asked, can, hasRight, payPeriod, ruleFor, scopeOf,
  type DatedRule, type DayKind, type EmployeeCategory, type Me, type RuleBefore, type RuleDef, type RuleField, type RuleRequestAction, type RuleRequestStatus, type RuleScope, type RuleStatus, type RuleValue, type RuleWho,
} from '@wfp/shared';
import { get } from './api';

export interface RuleRow extends DatedRule {
  scope: RuleScope; place: string; before: RuleBefore; status: RuleStatus; reason: string; note: string | null;
  /** The old value coming back after a temporary rule. */
  resumed: boolean; by: string; at: string; decidedBy: string | null; mayChange: boolean;
}
/** `mayApprove`: may approve a change there that they ask for themselves. */
export interface RulePlace { id: string; name: string; mayChange: boolean; mayApprove: boolean }
/** A change that waits for approval, or was refused or withdrawn. It counts for nothing. */
export interface RuleRequestRow {
  id: string; action: RuleRequestAction; key: string; scope: RuleScope; place: string; category: EmployeeCategory | null; value: RuleValue;
  /** What counts there without it. */
  now: RuleBefore | null; from: string; to: string | null; reason: string; status: RuleRequestStatus; by: string; at: string; decidedBy: string | null; note: string | null;
  mayDecide: boolean; needsOther: boolean; mayCancel: boolean;
}
/** The answer to every change: saved, or waiting for approval. */
export interface Saved { id: string; waiting: boolean }
export interface RuleBook {
  today: string; mayChangeCompany: boolean; mayApproveCompany: boolean; /** Changes need approval today. */ approval: boolean; requests: RuleRequestRow[];
  projects: RulePlace[]; sites: (RulePlace & { isActive: boolean; projectId: string | null })[]; rows: RuleRow[];
}

/** GET /rules/person/:id: every rule as it counts for one person on one day. */
export interface RuleSource { scope: RuleScope; place: string; category: EmployeeCategory | null; value: RuleValue; from: string; to: string | null; reason: string; by: string; decidedBy: string | null }
export interface PersonRules {
  date: string; person: { id: string; name: string; number: string; category: EmployeeCategory; site: string; firstDay: string; lastDay: string | null };
  working: boolean; site: string | null; project: string | null; day: DayKind | null;
  rules: { key: string; /** The day it is read on. */ on: string; hidden: boolean; value: RuleValue | null; from: RuleSource | null; above: { place: string; category: EmployeeCategory | null; value: RuleValue }[] }[];
}

export const RULES_URL = '/api/v1/rules';
export const useRules = () => useQuery({ queryKey: ['rules'], queryFn: () => get<RuleBook>(RULES_URL) });
/** Who may open the rules: whoever may change or approve them, or see the payroll. */
export const maySeeRules = (me: Me) => me.role !== 'platform_owner' && (me.role === 'company_owner' || hasRight(me, 'rules.change') || hasRight(me, 'rules.approve') || can(me, 'payroll'));

export const FOR_WORDS: Record<EmployeeCategory, string> = { labor: 'Labor only', staff: 'Staff only' };
export const SCOPE_WORDS: Record<RuleScope, string> = { company: 'The whole company', project: 'One project', site: 'One site', employee: 'One person' };

export const REQUEST_WORDS: Record<RuleRequestStatus, { text: string; tone: 'ok' | 'neutral' | 'warn' }> = {
  pending: { text: 'Waiting', tone: 'warn' }, approved: { text: 'Approved', tone: 'ok' }, refused: { text: 'Refused', tone: 'neutral' }, cancelled: { text: 'Withdrawn', tone: 'neutral' },
};
/** Changes this person can say yes or no to. */
export const toDecide = (b: RuleBook | undefined) => b?.requests.filter((r) => r.mayDecide && !r.needsOther) ?? [];

/** A place in a change. For one person: `siteId` = the site they work at. */
export interface Where { scope: RuleScope; projectId?: string | null; siteId?: string | null }
export const saidWhere = (r: RuleRow): Where => ({ scope: r.scope, projectId: r.projectId, siteId: r.siteId });
/** May this person approve their own change there? For a person whose site is not known here, only who may at every site. The server decides. */
export function mayApproveAt(b: RuleBook, w: Where): boolean {
  if (w.scope === 'company') return b.mayApproveCompany;
  if (w.scope === 'project') return !!b.projects.find((p) => p.id === w.projectId)?.mayApprove;
  return w.siteId ? !!b.sites.find((s) => s.id === w.siteId)?.mayApprove : b.sites.every((s) => s.mayApprove);
}

export const inForce = (rows: RuleRow[]) => rows.filter((r) => r.status === 'active');
export const atSite = (b: RuleBook, siteId: string): Omit<RuleWho, 'category'> => (siteId ? { siteId, projectId: b.sites.find((s) => s.id === siteId)?.projectId } : {});

/** Where a row stands on a day, in one word. */
export function rowState(r: RuleRow, today: string): { text: string; tone: 'ok' | 'neutral' | 'warn'; live: boolean } {
  if (r.status !== 'active') return { text: r.status === 'replaced' ? 'Replaced' : 'Removed', tone: 'neutral', live: false };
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
  if (d.timing !== 'period') return b.today;
  const category = d.category ?? 'staff';
  const schedule = ruleFor(inForce(b.rows), `${category}.schedule`, { category }, b.today).value;
  return addDays(payPeriod(schedule, b.today).to, 1);
}
