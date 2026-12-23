import type { EmployeeCategory, LineValues, Me, OfflinePack, PhoneSend, SendResult, Sheet, SheetEntry } from '@wfp/shared';
import { useSyncExternalStore } from 'react';
import { ApiError, post } from './api';

/**
 * Attendance without internet, on the phone.
 *  - `pack`: the sheets the person may still enter (GET /attendance/offline), kept per person.
 *  - `outbox`: marks made without internet, one item per sheet, sent by `sendWaiting` once there is a connection. Each item has its own id,
 *    made here, so the server enters it once however often it arrives. An item that has been sent once is never changed again; later
 *    marks for that sheet go into a new one, which says what the earlier one wanted, so it does not clash with itself.
 *  - `me`: the person's details, so the app opens without internet.
 * Kept in IndexedDB (in memory where there is none, as in tests). Sign-out removes it once nothing waits (`forgetPerson`).
 */

// ---- Storage ----

const DB = 'wfp-offline', STORE = 'kv';
let dbOpen: Promise<IDBDatabase | null> | null = null;
const memory = new Map<string, unknown>();
function db(): Promise<IDBDatabase | null> {
  if (dbOpen) return dbOpen;
  dbOpen = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbOpen;
}
function done<T>(r: IDBRequest<T>) { return new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); }
async function read<T>(key: string): Promise<T | undefined> {
  const d = await db();
  if (!d) return memory.get(key) as T | undefined;
  return done(d.transaction(STORE).objectStore(STORE).get(key)) as Promise<T | undefined>;
}
async function write(key: string, value: unknown) {
  const d = await db();
  if (!d) { memory.set(key, structuredClone(value)); return; }
  await done(d.transaction(STORE, 'readwrite').objectStore(STORE).put(value, key));
}
async function remove(key: string) {
  const d = await db();
  if (!d) { memory.delete(key); return; }
  await done(d.transaction(STORE, 'readwrite').objectStore(STORE).delete(key));
}
async function keys(prefix: string): Promise<string[]> {
  const d = await db();
  const all = d ? ((await done(d.transaction(STORE).objectStore(STORE).getAllKeys())) as string[]) : [...memory.keys()];
  return all.filter((k) => typeof k === 'string' && k.startsWith(prefix));
}

/** An id made here. crypto.randomUUID needs https; getRandomValues does not. */
export function newId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40; b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** The person and the end of a sign-in token, read from it (it is not checked here: the server does that). */
export function tokenInfo(token: string | null): { user: string; ends: number } | null {
  try {
    const p = JSON.parse(atob(token!.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: string; exp?: number };
    return p.sub ? { user: p.sub, ends: (p.exp ?? 0) * 1000 } : null;
  } catch { return null; }
}
/** No answer from the server at all: no signal, or the server cannot be reached. */
export const noConnection = (e: unknown) => !(e instanceof ApiError) || e.status === 502 || e.status === 503 || e.status === 504;

// ---- What is kept, and who hears about changes ----

export interface WaitingLine { statusId: string | null; hours?: number; overtime?: number; remarks?: string | null; /** What it was before these marks. */ was: LineValues | null }
export interface Waiting {
  id: string; user: string; /** Their name, to say whose marks wait. */ userName?: string; siteId: string; siteName: string; date: string; category: EmployeeCategory;
  madeAt: string; submit: boolean; entries: Record<string, WaitingLine>; names: Record<string, string>;
  /** waiting: not sent yet; sending: on its way; sent: the server answered; problem: refused, see `problem`. */
  state: 'waiting' | 'sending' | 'sent' | 'problem'; tries: number;
  result?: SendResult; problem?: { code: string; message: string; reason?: string }; seen?: boolean;
}

let items: Waiting[] = [];
const packs = new Map<string, OfflinePack>();
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();
let version = 0;
const tell = () => { version += 1; for (const l of listeners) l(); };
const save = async (w: Waiting) => { await write(`out:${w.id}`, w); tell(); };

const WEEK = 7 * 86_400_000;
/** Reads what the phone kept. Answers that were looked at a week ago are forgotten. */
export function ready() {
  loaded ??= (async () => {
    const all = await Promise.all((await keys('out:')).map((k) => read<Waiting>(k)));
    items = [];
    for (const w of all) {
      if (!w) continue;
      if (w.state === 'sending') w.state = 'waiting'; // the app closed on the way: send it again, with the same id
      if (w.state !== 'waiting' && w.seen && Date.now() - Date.parse(w.madeAt) > WEEK) { await remove(`out:${w.id}`); continue; }
      items.push(w);
    }
    for (const k of await keys('pack:')) { const p = await read<OfflinePack>(k); if (p) packs.set(p.userId, p); }
    tell();
  })();
  return loaded;
}
/** For tests: forget what is in memory and read the storage again. */
export function reloadForTests() { loaded = null; items = []; packs.clear(); return ready(); }

export function useOutbox(user: string | undefined) {
  useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => version, () => version);
  return user ? items.filter((w) => w.user === user) : [];
}
export const outboxOf = (user: string) => items.filter((w) => w.user === user);
/** Somebody's marks wait on this phone (also people other than the one signed in). */
export const othersWaiting = (user: string) => items.some((w) => w.user !== user && (w.state === 'waiting' || w.state === 'sending'));
/** The people whose marks wait on this phone, each once. */
export function waitingPeople(except?: string) {
  const seen = new Map<string, string>();
  for (const w of items) if (w.user !== except && (w.state === 'waiting' || w.state === 'sending')) seen.set(w.user, w.userName || seen.get(w.user) || '');
  return [...seen].map(([user, name]) => ({ user, name }));
}
/** How many sheets of this person are not sent yet. */
export const unsentCount = (user: string) => items.filter((w) => w.user === user && (w.state === 'waiting' || w.state === 'sending')).length;
/**
 * May the person go on entering on the kept copy? Not when the company says to sign in again first (offlineSignIn = no) and the sign-in
 * has ended. With a connection the server decides anyway.
 */
export function mayEnterOffline(pack: Pick<OfflinePack, 'afterSignIn'> | undefined, token: string | null, now = Date.now()) {
  if (!pack || pack.afterSignIn) return true;
  const t = tokenInfo(token);
  return !!t && t.ends > now;
}

// ---- The kept sheets ----

export async function keepPack(p: OfflinePack) { packs.set(p.userId, p); await write(`pack:${p.userId}`, p); tell(); }
/** Business rule offlineMode: only with 'full' does the phone keep days to enter without internet, and send marks later. */
export type OfflineMode = 'full' | 'typing' | 'online';
let mode: OfflineMode = 'full';
export const offlineMode = () => mode;
export function setOfflineMode(m: OfflineMode) { mode = m; }
export const packOf = (user: string) => (mode === 'full' ? packs.get(user) : undefined);
export function keptSheet(user: string, siteId: string, date: string, category: string): Sheet | undefined {
  return packOf(user)?.sheets.find((s) => s.site.id === siteId && s.date === date && s.category === category);
}
/** A sheet the server just sent: the kept copy becomes the same (without wages), so later marks start from what the server has. */
export async function refreshKept(user: string, s: Sheet) {
  const p = packs.get(user);
  const i = p?.sheets.findIndex((x) => x.site.id === s.site.id && x.date === s.date && x.category === s.category) ?? -1;
  if (!p || i < 0) return;
  const sheets = [...p.sheets];
  sheets[i] = { ...s, showWage: false, people: s.people.map(({ wage: _wage, ...x }) => x) };
  await keepPack({ ...p, sheets });
}
export async function keepMe(me: Me) { await write(`me:${me.user.id}`, me); }
export const keptMe = (user: string) => read<Me>(`me:${user}`);

const sameSheet = (w: Waiting, s: { siteId: string; date: string; category: string }) => w.siteId === s.siteId && w.date === s.date && w.category === s.category;
const unsent = (w: Waiting) => w.state === 'waiting' || w.state === 'sending';
/** Marks of this sheet that wait on the phone. */
export const waitingFor = (user: string, s: { siteId: string; date: string; category: string }) => items.filter((w) => w.user === user && sameSheet(w, s) && unsent(w));

const valuesOf = (e: SheetEntry | null): LineValues | null => (e ? { statusId: e.statusId, hours: e.hours, overtime: e.overtime, remarks: e.remarks } : null);
const lineValues = (l: WaitingLine): LineValues | null => (l.statusId ? { statusId: l.statusId, hours: l.hours ?? 0, overtime: l.overtime ?? 0, remarks: l.remarks ?? null } : null);

/**
 * The sheet as this phone sees it: the server's, or the kept one, with the marks that wait here put on it.
 * `waiting`: the people whose marks have not reached the server.
 */
export function withWaiting(user: string, s: Sheet): { sheet: Sheet; waiting: Set<string>; submitted: boolean } {
  const list = waitingFor(user, { siteId: s.site.id, date: s.date, category: s.category });
  if (!list.length) return { sheet: s, waiting: new Set(), submitted: false };
  const latest = new Map<string, WaitingLine>();
  for (const w of [...list].sort((a, b) => a.madeAt.localeCompare(b.madeAt))) for (const [id, l] of Object.entries(w.entries)) latest.set(id, l);
  const people = s.people.map((p) => {
    const l = latest.get(p.id);
    if (!l) return p;
    const v = lineValues(l);
    return { ...p, entry: v ? { ...v, overtimeStatus: 'none' as const } : null };
  });
  return { sheet: { ...s, people }, waiting: new Set(latest.keys()), submitted: list.some((w) => w.submit) };
}

/**
 * Keeps marks on the phone, to be sent later. `sheet` is the server's or the kept sheet, without marks of the phone on it.
 * Lines already waiting keep what they were before; a sheet already sent once gets a new item.
 */
export async function keepMarks(user: string, sheet: Sheet, entries: PhoneSend['entries'] extends (infer E)[] ? Omit<E, 'was'>[] : never, submit: boolean, userName = '') {
  await ready();
  const k = { siteId: sheet.site.id, date: sheet.date, category: sheet.category };
  const earlier = waitingFor(user, k).sort((a, b) => a.madeAt.localeCompare(b.madeAt));
  let w = earlier.find((x) => x.state === 'waiting' && x.tries === 0);
  if (!w) {
    w = { id: newId(), user, ...k, siteName: sheet.site.name, madeAt: new Date().toISOString(), submit: false, entries: {}, names: {}, state: 'waiting', tries: 0 };
    items.push(w);
  }
  for (const e of entries) {
    const before = w.entries[e.employeeId]?.was;
    // What the server will have for this line once the earlier sends are in, or what it has now.
    const previous = [...earlier].reverse().find((x) => x !== w && x.entries[e.employeeId]);
    const was = before !== undefined ? before : previous ? lineValues(previous.entries[e.employeeId]!) : valuesOf(sheet.people.find((p) => p.id === e.employeeId)?.entry ?? null);
    w.entries[e.employeeId] = { ...e, was };
    w.names[e.employeeId] = sheet.people.find((p) => p.id === e.employeeId)?.name ?? '';
  }
  w.submit ||= submit;
  if (userName) w.userName = userName;
  w.madeAt = new Date().toISOString();
  await save(w);
  return w;
}

/** Sheets the server sent back, to show at once. */
const sheetListeners = new Set<(s: Sheet) => void>();
export function onSentSheet(l: (s: Sheet) => void) { sheetListeners.add(l); return () => { sheetListeners.delete(l); }; }

let sending: Promise<number> | null = null;
/** Sends what waits for this person, oldest first. Stops at the first send without an answer. Returns how many were sent. */
export function sendWaiting(user: string): Promise<number> {
  sending ??= (async () => {
    await ready();
    let sent = 0;
    try {
      for (const w of items.filter((x) => x.user === user && x.state === 'waiting').sort((a, b) => a.madeAt.localeCompare(b.madeAt))) {
        w.state = 'sending'; w.tries += 1;
        await save(w);
        try {
          const body: PhoneSend = {
            id: w.id, siteId: w.siteId, date: w.date, category: w.category, madeAt: w.madeAt, submit: w.submit,
            entries: Object.entries(w.entries).map(([employeeId, l]) => ({ employeeId, ...l })),
          };
          const r = await post<{ result: SendResult; sheet: Sheet }>('/api/v1/attendance/offline', body);
          Object.assign(w, { state: 'sent', result: r.result, seen: !r.result.corrections.length && !r.result.dropped.length && !r.result.notSubmitted });
          await save(w);
          for (const l of sheetListeners) l(r.sheet);
          sent += 1;
        } catch (e) {
          if (noConnection(e) || (e instanceof ApiError && (e.status === 401 || e.status >= 500))) { w.state = 'waiting'; await save(w); break; }
          const err = e as ApiError;
          const reason = (err.details as { reason?: string } | undefined)?.reason;
          Object.assign(w, { state: 'problem', problem: { code: err.code, message: err.message, ...(reason ? { reason } : {}) } });
          await save(w);
        }
      }
    } finally { sending = null; }
    return sent;
  })();
  return sending;
}

/** The person has read the answer. */
export async function markSeen(id: string) { const w = items.find((x) => x.id === id); if (w) { w.seen = true; await save(w); } }

/** At sign-out: everything of this person goes, except marks that still wait: those stay, to be sent after the next sign-in. */
export async function forgetPerson(user: string) {
  await ready();
  const left = items.filter((w) => w.user === user && unsent(w));
  for (const w of items.filter((x) => x.user === user && !unsent(x))) await remove(`out:${w.id}`);
  items = items.filter((x) => x.user !== user || unsent(x));
  packs.delete(user); await remove(`pack:${user}`); await remove(`me:${user}`);
  tell();
  return left.length;
}

export type { OfflinePack };
