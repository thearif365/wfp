import { useQuery } from '@tanstack/react-query';
import { atWork, entryProblem, todayIn, usualHours, type EntryLimits, type Sheet, type SheetPerson, type SheetSite } from '@wfp/shared';
import { useSyncExternalStore } from 'react';
import { get } from './api';
import { keptSheet, noConnection, packOf, ready, refreshKept } from './offline';

export const REGISTER = '/api/v1/attendance/register';
export const sheetKey = (siteId: string, date: string, category: string) => ['attendance', 'sheet', siteId, date, category];
/** A sheet, and when it is the copy kept on the phone (no connection): when that was made. */
export type ShownSheet = Sheet & { kept?: string };
/** No connection: what the phone kept, if anything. */
async function orKept<T>(load: () => Promise<T>, kept: () => T | undefined): Promise<T> {
  try { return await load(); } catch (e) {
    if (!noConnection(e)) throw e;
    await ready();
    const k = kept();
    if (k === undefined) throw e;
    return k;
  }
}
/** `all`: also sites that are switched off, to look back. Without a connection: the sites kept on the phone. */
export const useRegisterSites = (all = false, user?: string) => useQuery({
  queryKey: ['attendance', 'sites', all],
  queryFn: () => orKept(() => get<{ today: string; sites: SheetSite[]; kept?: string }>(`/api/v1/attendance/sites${all ? '?all=1' : ''}`), () => {
    const p = user ? packOf(user) : undefined;
    return p && { today: todayIn(p.timezone), sites: p.sites, kept: p.madeAt };
  }),
});
export const useSheet = (siteId: string, date: string, category: string, user?: string) => useQuery({
  queryKey: sheetKey(siteId, date, category), enabled: !!siteId,
  queryFn: () => orKept<ShownSheet>(async () => {
    const s = await get<Sheet>(`${REGISTER}?siteId=${siteId}&date=${date}&category=${category}`);
    if (user) void refreshKept(user, s);
    return s;
  }, () => {
    const s = user ? keptSheet(user, siteId, date, category) : undefined;
    return s && { ...s, kept: packOf(user!)!.madeAt };
  }),
});

// ---- One person's line while it is being entered ----

/** What is in the boxes: text, so "1." can be typed. No status = not marked. */
export interface Mark { statusId: string; hours: string; overtime: string; remarks: string }
export type Marks = Record<string, Mark>;
type Status = Sheet['statuses'][number];

const num = (s: string) => (s.trim() ? Number(s.replace(',', '.')) : 0);
const text = (n: number) => (n ? String(n) : '');
export const markOf = (p: SheetPerson): Mark => ({ statusId: p.entry?.statusId ?? '', hours: text(p.entry?.hours ?? 0), overtime: text(p.entry?.overtime ?? 0), remarks: p.entry?.remarks ?? '' });
export const marksOf = (s: Sheet): Marks => Object.fromEntries(s.people.map((p) => [p.id, markOf(p)]));
const same = (a: Mark, b: Mark) => a.statusId === b.statusId && num(a.hours) === num(b.hours) && num(a.overtime) === num(b.overtime) && a.remarks.trim() === b.remarks.trim();
/** The people whose line is not as it was saved. */
export const changed = (s: Sheet, m: Marks) => s.people.filter((p) => m[p.id] && !same(m[p.id]!, markOf(p)));

/** Another status: the hours become the usual ones for it; overtime stays only for somebody at work. */
export function withStatus(m: Mark, status: Status, l: EntryLimits): Mark {
  return { ...m, statusId: status.id, hours: text(usualHours(status.meaning, l.standard)), overtime: atWork(status.meaning) && l.overtime ? m.overtime : '' };
}
/** One more or one less hour of overtime, within what the rules allow. */
export const stepOvertime = (m: Mark, by: number, l: EntryLimits): Mark => ({ ...m, overtime: text(Math.min(l.overtime, Math.max(0, (num(m.overtime) || 0) + by))) });

export type { LineProblem } from './register-words';
import type { LineProblem } from './register-words';
export function lineProblem(m: Mark, p: SheetPerson, statuses: Status[]): LineProblem | null {
  const s = statuses.find((x) => x.id === m.statusId);
  if (!s) return null;
  const hours = num(m.hours), overtime = num(m.overtime);
  if (![hours, overtime].every((n) => Number.isFinite(n) && n >= 0 && Number(n.toFixed(2)) === n)) return 'notNumber';
  return entryProblem(s.meaning, hours, overtime, p.limits);
}
export const toSend = (people: SheetPerson[], m: Marks) => people.map((p) => {
  const x = m[p.id]!;
  return { employeeId: p.id, statusId: x.statusId || null, ...(x.statusId ? { hours: num(x.hours), overtime: num(x.overtime), remarks: x.remarks.trim() || null } : {}) };
});

export function totals(s: Sheet, m: Marks) {
  const by = new Map<string, number>();
  let missing = 0, overtime = 0;
  for (const p of s.people) {
    const x = m[p.id]!;
    if (!x.statusId) missing += 1; else by.set(x.statusId, (by.get(x.statusId) ?? 0) + 1);
    overtime += Math.round((num(x.overtime) || 0) * 100);
  }
  return { missing, overtime: overtime / 100, by: s.statuses.filter((st) => by.has(st.id)).map((st) => ({ status: st, count: by.get(st.id)! })) };
}

/**
 * Marks that are typed but not saved, kept while the person looks at another day, site or page of the program. They are gone when
 * the browser closes (it asks first), except where the company keeps typed marks on the phone (business rule offlineMode = typing):
 * then they are written to the phone and come back when the program is opened again.
 */
interface Unsaved { user: string; siteId: string; date: string; category: string; version: number; marks: Marks }
const unsaved = new Map<string, Unsaved>();
const listeners = new Set<() => void>();
let list: Unsaved[] = [];
const STORE = 'wfp.register.typed';
let onPhone = false;
const tell = () => {
  list = [...unsaved.values()];
  if (onPhone) { try { localStorage.setItem(STORE, JSON.stringify(list)); } catch { /* full or private: kept in memory */ } }
  for (const l of listeners) l();
};
/** offlineMode = typing: typed marks are kept on the phone. Switching it on brings back what the phone kept; off forgets the phone's copy. */
export function setKeepTyping(on: boolean) {
  if (on === onPhone) return;
  onPhone = on;
  if (!on) { try { localStorage.removeItem(STORE); } catch { /* nothing kept */ } return; }
  try { for (const u of JSON.parse(localStorage.getItem(STORE) ?? '[]') as Unsaved[]) if (!unsaved.has(keyOf(u))) unsaved.set(keyOf(u), u); } catch { /* unreadable: start empty */ }
  tell();
}
/** Signing out: this person's typed marks go (the program asks first when there are any). */
export function forgetTyped(user: string) {
  let gone = false;
  for (const [k, u] of unsaved) if (u.user === user) { unsaved.delete(k); gone = true; }
  if (gone) tell();
}
const keyOf = (u: Pick<Unsaved, 'user' | 'siteId' | 'date' | 'category'>) => [u.user, u.siteId, u.date, u.category].join(' ');
const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
export function keepUnsaved(u: Unsaved | Omit<Unsaved, 'marks' | 'version'>) {
  if ('marks' in u) unsaved.set(keyOf(u), u); else if (!unsaved.delete(keyOf(u))) return;
  if (unsaved.size) window.addEventListener('beforeunload', warn); else window.removeEventListener('beforeunload', warn);
  tell();
}
export const readUnsaved = (u: Omit<Unsaved, 'marks' | 'version'>) => unsaved.get(keyOf(u));
export function useUnsaved(user: string) {
  const all = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => list, () => list);
  return all.filter((u) => u.user === user);
}

// ---- English and Urdu ----

export { deviceLanguage, useLanguage, type Language } from './language';

export { WORDS, type Words } from './register-words';
