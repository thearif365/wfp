import { useQuery } from '@tanstack/react-query';
import { atWork, entryProblem, todayIn, usualHours, type EntryLimits, type EntryProblem, type Sheet, type SheetClosed, type SheetPerson, type SheetSite } from '@wfp/shared';
import { useState, useSyncExternalStore } from 'react';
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

export type LineProblem = EntryProblem | 'notNumber';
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
 * the browser closes (it asks first). Phase 5 keeps them on the phone.
 */
interface Unsaved { user: string; siteId: string; date: string; category: string; version: number; marks: Marks }
const unsaved = new Map<string, Unsaved>();
const listeners = new Set<() => void>();
let list: Unsaved[] = [];
const tell = () => { list = [...unsaved.values()]; for (const l of listeners) l(); };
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

export type Language = 'en' | 'ur';
const LANGUAGE = 'wfp.register.language';
/** The language last picked on this device, outside a page (sign-in, sign-out). */
export const deviceLanguage = (): Language => { try { return localStorage.getItem(LANGUAGE) === 'ur' ? 'ur' : 'en'; } catch { return 'en'; } };
/** The language of the register on this device. */
export function useLanguage(): [Language, (l: Language) => void] {
  const [lang, setLang] = useState<Language>(() => { try { return localStorage.getItem(LANGUAGE) === 'ur' ? 'ur' : 'en'; } catch { return 'en'; } });
  return [lang, (l) => { setLang(l); try { localStorage.setItem(LANGUAGE, l); } catch { /* private mode: for this page only */ } }];
}

const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);
const en = {
  title: 'Daily Attendance', labor: 'Labor', staff: 'Staff', site: 'Site', date: 'Date', before: 'Day before', after: 'Day after', today: 'Today', find: 'Find a name or number',
  days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  all: (status: string) => `All ${status.toLowerCase()}`, rest: (status: string) => `The rest ${status.toLowerCase()}`, setAll: (status: string) => `Everybody is marked already. Change everyone to "${status}"?`, yes: 'Yes, change all', cancel: 'Cancel',
  other: 'Other', hours: 'Hours', overtime: 'Overtime', more: 'One hour more', less: 'One hour less', note: 'Note', addNote: 'Add a note', wage: 'Daily wage',
  weekly: 'Weekly holiday', everyoneOff: (what: string) => `${what}. Mark who worked as present.`,
  missing: (n: number) => `${people(n)} not marked`, onlyMissing: 'Not marked yet', everyone: 'Everyone', total: (n: number) => people(n), overtimeSum: (h: number) => `${h} h overtime`,
  save: 'Save draft', submit: 'Submit', saveChanges: 'Save changes', saving: 'Saving…', saved: 'Saved.', submitted: 'Submitted.', discard: 'Undo changes', reload: 'Load it again', stale: 'Someone else has changed this sheet. Load it again, then enter your changes again.', noSignal: 'No connection. Check the signal, then try again.', noSignalKept: 'No connection, so this is not saved yet. Your marks are still here: try again when there is a signal.',
  askSubmit: (n: number, date: string) => `Submit the attendance of ${people(n)} for ${date}?`,
  thenLocked: 'After that only HR can open it again.', thenHours: (h: number) => `You can still change it for ${h} ${h === 1 ? 'hour' : 'hours'}.`, thenApproval: 'You can still change it until HR approves it.',
  unmarked: (n: number) => `${people(n)} not marked yet. Mark everybody, then submit.`, wrong: 'Please correct the lines marked in red.',
  state: { new: 'Not entered', draft: 'Draft', submitted: 'Submitted', frozen: 'Locked' }, late: 'Late', waiting: 'Waits for HR',
  by: (name: string, at: string) => `Submitted by ${name}, ${at}.`, approved: (name: string) => `Approved by ${name}.`, until: (at: string) => `Submit by ${at}.`,
  locksAt: (at: string) => `You can change it until ${at}.`, openUntilApproved: 'You can change it until HR approves it.', askHr: 'If something is wrong, press Correct next to the name.',
  lateNow: { allowed: 'The time to submit this day has passed. It will be marked late.', hr: 'The time to submit this day has passed. HR must accept it.', refused: 'The time for the site to submit this day has passed. It will be marked late.' },
  reopened: 'HR opened this sheet again. Change it and submit it.',
  closed: { view: 'You can only look at attendance here.', future: 'This day has not come yet.', frozen: '', siteOff: 'This site is switched off.', late: 'The time to submit this day has passed. Ask HR to enter it.', nobody: 'Nobody works at this site on this date.' } as Record<SheetClosed, string>,
  ot: { none: '', pending: 'waits for HR', approved: 'approved', refused: 'refused' },
  correct: 'Correct', correctTitle: 'Correct this line', correctWas: 'On the sheet', correctNone: 'Not marked', correctReason: 'Why?', correctAsk: 'HR looks at it first. Until then the sheet stays as it is.', correctSend: 'Send to HR', correctNow: 'Correct now',
  correctSent: 'Sent to HR.', correctDone: 'Corrected.', correctPick: 'Pick what is right.', correctSame: 'Nothing is different yet.', correctWhy: 'Write why it must change.', correctWaits: 'Correction waits for HR', corrected: 'Corrected',
  alsoUnsaved: 'Not saved yet:', stillToSend: 'Still to submit:', allOfThem: 'See all', nobodyFound: 'No one found.', loading: 'Loading…',
  keptCopy: (at: string) => `No internet. This is the attendance the phone kept at ${at}. What you enter is sent when there is a signal.`,
  notKept: 'No internet, and this day is not kept on the phone. Open it when there is a signal.',
  keptOnPhone: 'Saved on this phone. It is sent when there is a signal.', submittedOnPhone: 'Submitted on this phone. It is sent when there is a signal.',
  notSent: 'Not sent yet', submittedHere: 'Submitted on this phone', waitingSheets: (n: number) => (n === 1 ? '1 sheet is not sent yet.' : `${n} sheets are not sent yet.`), sendNow: 'Send now', sendingNow: 'Sending…',
  sentNote: (what: string) => `Sent: ${what}.`, toHr: (names: string) => `${names}: sent to HR as a correction request.`,
  dropped: (name: string, why: string) => `${name || 'Someone'}: not entered, ${why}.`,
  droppedWhy: { notHere: 'not at this site on that day', wrong: 'the mark is not allowed', clash: 'someone else had changed it', locked: 'the sheet was locked', waits: 'a correction for this person already waits for HR' },
  notSubmittedNote: (n: number) => `Not submitted: ${people(n)} not marked yet. Mark them, then submit again.`, lateNote: 'It arrived after the time to submit, so it is marked late.',
  problemNote: (what: string) => `Could not be entered: ${what}.`, ok: 'OK',
  signInFirst: 'Your sign-in has ended. Sign in again when there is a signal. Marks you already made still wait on this phone.',
  othersWait: (names: string) => `Marks of ${names} also wait on this phone. Only they can send them, after they sign in.`,
  signOutAsk: (n: number) => `${n === 1 ? '1 sheet is' : `${n} sheets are`} not sent yet. If you sign out now, the marks stay on this phone and are sent after you sign in again. Sign out?`,
  signOutYes: 'Sign out', stay: 'Stay signed in', loginWaits: (names: string) => `Marks not sent yet wait on this phone for ${names}. Sign in as them, where there is a signal, to send them.`,
  problem: {
    notNumber: () => 'Enter a number, like 8 or 1.5.', noHalf: () => 'A half day is not allowed here.', notAtWork: () => 'No hours for someone who was not at work.', noHours: () => 'Enter the hours worked.',
    tooManyHours: (l: EntryLimits) => `A full day is ${l.standard} hours. Enter the rest as overtime.`, noOvertime: () => 'Overtime is not paid here.', tooMuchOvertime: (l: EntryLimits) => `At most ${l.overtime} hours of overtime.`, longDay: () => 'A day has only 24 hours.',
  } satisfies Record<LineProblem, (l: EntryLimits) => string>,
};
export type Words = typeof en;
const ur: Words = {
  title: 'روزانہ حاضری', labor: 'مزدور', staff: 'عملہ', site: 'سائٹ', date: 'تاریخ', before: 'پچھلا دن', after: 'اگلا دن', today: 'آج', find: 'نام یا نمبر تلاش کریں',
  days: ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'],
  all: (s) => `سب ${s}`, rest: (s) => `باقی سب ${s}`, setAll: (s) => `سب کی حاضری لگ چکی ہے۔ کیا سب کو "${s}" کر دیں؟`, yes: 'جی ہاں، سب بدل دیں', cancel: 'رہنے دیں',
  other: 'دیگر', hours: 'گھنٹے', overtime: 'اوور ٹائم', more: 'ایک گھنٹہ زیادہ', less: 'ایک گھنٹہ کم', note: 'نوٹ', addNote: 'نوٹ لکھیں', wage: 'یومیہ اجرت',
  weekly: 'ہفتہ وار چھٹی', everyoneOff: (w) => `${w}۔ جس نے کام کیا اسے حاضر لگائیں۔`,
  missing: (n) => `${n} کی حاضری باقی ہے`, onlyMissing: 'جن کی باقی ہے', everyone: 'سب', total: (n) => `${n} افراد`, overtimeSum: (h) => `اوور ٹائم ${h} گھنٹے`,
  save: 'محفوظ کریں', submit: 'جمع کرائیں', saveChanges: 'تبدیلیاں محفوظ کریں', saving: 'محفوظ ہو رہا ہے…', saved: 'محفوظ ہو گیا۔', submitted: 'حاضری جمع ہو گئی۔', discard: 'تبدیلیاں واپس لیں', reload: 'دوبارہ کھولیں', stale: 'کسی اور نے یہ حاضری بدل دی ہے۔ اسے دوبارہ کھولیں، پھر اپنی تبدیلیاں کریں۔', noSignal: 'انٹرنیٹ نہیں ہے۔ سگنل دیکھیں، پھر دوبارہ کوشش کریں۔', noSignalKept: 'انٹرنیٹ نہیں ہے، اس لیے ابھی محفوظ نہیں ہوا۔ آپ کی لگائی ہوئی حاضری یہیں ہے: سگنل آنے پر دوبارہ کوشش کریں۔',
  askSubmit: (n, d) => `${d} کی ${n} افراد کی حاضری جمع کرائیں؟`,
  thenLocked: 'اس کے بعد صرف ایچ آر اسے دوبارہ کھول سکتا ہے۔', thenHours: (h) => `آپ ${h} گھنٹے تک اسے بدل سکتے ہیں۔`, thenApproval: 'ایچ آر کی منظوری تک آپ اسے بدل سکتے ہیں۔',
  unmarked: (n) => `${n} افراد کی حاضری باقی ہے۔ پہلے سب کی حاضری لگائیں، پھر جمع کرائیں۔`, wrong: 'سرخ نشان والی لائنیں درست کریں۔',
  state: { new: 'ابھی نہیں لگی', draft: 'نامکمل', submitted: 'جمع شدہ', frozen: 'بند' }, late: 'دیر سے', waiting: 'ایچ آر کی منظوری باقی',
  by: (n, at) => `${n} نے ${at} پر جمع کرائی۔`, approved: (n) => `${n} نے منظور کی۔`, until: (at) => `${at} تک جمع کرائیں۔`,
  locksAt: (at) => `آپ ${at} تک اسے بدل سکتے ہیں۔`, openUntilApproved: 'ایچ آر کی منظوری تک آپ اسے بدل سکتے ہیں۔', askHr: 'اگر کچھ غلط ہے تو نام کے ساتھ "درست کریں" دبائیں۔',
  lateNow: { allowed: 'اس دن کی حاضری کا وقت گزر چکا ہے۔ اس پر "دیر سے" لکھا جائے گا۔', hr: 'اس دن کی حاضری کا وقت گزر چکا ہے۔ ایچ آر کی منظوری ضروری ہو گی۔', refused: 'سائٹ کے لیے اس دن کی حاضری کا وقت گزر چکا ہے۔ اس پر "دیر سے" لکھا جائے گا۔' },
  reopened: 'ایچ آر نے یہ حاضری دوبارہ کھولی ہے۔ درست کر کے جمع کرائیں۔',
  closed: { view: 'آپ یہاں حاضری صرف دیکھ سکتے ہیں۔', future: 'یہ دن ابھی نہیں آیا۔', frozen: '', siteOff: 'یہ سائٹ بند ہے۔', late: 'اس دن کی حاضری کا وقت گزر چکا ہے۔ ایچ آر سے کہیں۔', nobody: 'اس تاریخ کو اس سائٹ پر کوئی کام نہیں کرتا۔' },
  ot: { none: '', pending: 'منظوری باقی', approved: 'منظور', refused: 'نامنظور' },
  correct: 'درست کریں', correctTitle: 'حاضری درست کریں', correctWas: 'اس وقت لکھا ہے', correctNone: 'حاضری نہیں لگی', correctReason: 'وجہ؟', correctAsk: 'پہلے ایچ آر اسے دیکھے گا۔ تب تک حاضری ویسی ہی رہے گی۔', correctSend: 'ایچ آر کو بھیجیں', correctNow: 'ابھی درست کریں',
  correctSent: 'ایچ آر کو بھیج دیا گیا۔', correctDone: 'درست ہو گیا۔', correctPick: 'صحیح حاضری چنیں۔', correctSame: 'ابھی کچھ نہیں بدلا۔', correctWhy: 'تبدیلی کی وجہ لکھیں۔', correctWaits: 'ایچ آر کی منظوری باقی', corrected: 'درست کی گئی',
  alsoUnsaved: 'ابھی محفوظ نہیں:', stillToSend: 'ابھی جمع کرانی ہے:', allOfThem: 'سب دیکھیں', nobodyFound: 'کوئی نہیں ملا۔', loading: 'کھل رہا ہے…',
  keptCopy: (at) => `انٹرنیٹ نہیں ہے۔ یہ وہ حاضری ہے جو فون میں ${at} پر رکھی گئی تھی۔ جو آپ لگائیں گے وہ سگنل آنے پر بھیج دی جائے گی۔`,
  notKept: 'انٹرنیٹ نہیں ہے، اور یہ دن فون میں موجود نہیں۔ سگنل آنے پر کھولیں۔',
  keptOnPhone: 'فون میں محفوظ ہو گیا۔ سگنل آنے پر بھیج دیا جائے گا۔', submittedOnPhone: 'فون میں جمع ہو گئی۔ سگنل آنے پر بھیج دی جائے گی۔',
  notSent: 'ابھی نہیں بھیجی', submittedHere: 'فون میں جمع شدہ', waitingSheets: (n) => `${n} حاضری شیٹ ابھی نہیں بھیجی گئی۔`, sendNow: 'ابھی بھیجیں', sendingNow: 'بھیجی جا رہی ہے…',
  sentNote: (what) => `بھیج دی گئی: ${what}۔`, toHr: (names) => `${names}: درستگی کی درخواست کے طور پر ایچ آر کو بھیج دی گئی۔`,
  dropped: (name, why) => `${name || 'ایک فرد'}: درج نہیں ہوئی، ${why}۔`,
  droppedWhy: { notHere: 'اس دن اس سائٹ پر نہیں تھا', wrong: 'یہ حاضری نہیں لگ سکتی', clash: 'کسی اور نے اسے بدل دیا تھا', locked: 'حاضری بند ہو چکی تھی', waits: 'اس فرد کی ایک درستگی پہلے ہی ایچ آر کے پاس ہے' },
  notSubmittedNote: (n) => `جمع نہیں ہوئی: ${n} افراد کی حاضری باقی ہے۔ ان کی حاضری لگا کر دوبارہ جمع کرائیں۔`, lateNote: 'یہ وقت گزرنے کے بعد پہنچی، اس لیے اس پر "دیر سے" لکھا گیا۔',
  problemNote: (what) => `درج نہیں ہو سکی: ${what}۔`, ok: 'ٹھیک ہے',
  signInFirst: 'آپ کا لاگ اِن ختم ہو گیا ہے۔ سگنل آنے پر دوبارہ لاگ اِن کریں۔ جو حاضری آپ لگا چکے ہیں وہ فون میں محفوظ ہے۔',
  othersWait: (names) => `${names} کی لگائی ہوئی حاضری بھی اس فون میں بھیجنا باقی ہے۔ صرف وہی لاگ اِن کر کے اسے بھیج سکتے ہیں۔`,
  signOutAsk: (n) => `${n} حاضری شیٹ ابھی نہیں بھیجی گئی۔ اگر آپ ابھی لاگ آؤٹ کریں تو یہ فون میں رہے گی اور دوبارہ لاگ اِن کرنے پر بھیج دی جائے گی۔ لاگ آؤٹ کریں؟`,
  signOutYes: 'لاگ آؤٹ کریں', stay: 'لاگ اِن رہیں', loginWaits: (names) => `اس فون میں ${names} کی حاضری بھیجنا باقی ہے۔ سگنل والی جگہ پر انہی کے نام سے لاگ اِن کریں تاکہ یہ بھیج دی جائے۔`,
  problem: {
    notNumber: () => 'نمبر لکھیں، جیسے 8 یا 1.5', noHalf: () => 'یہاں آدھا دن نہیں لگ سکتا۔', notAtWork: () => 'جو کام پر نہیں تھا اس کے گھنٹے نہیں ہوتے۔', noHours: () => 'کام کے گھنٹے لکھیں۔',
    tooManyHours: (l) => `پورا دن ${l.standard} گھنٹے کا ہے۔ باقی اوور ٹائم میں لکھیں۔`, noOvertime: () => 'یہاں اوور ٹائم نہیں ملتا۔', tooMuchOvertime: (l) => `اوور ٹائم زیادہ سے زیادہ ${l.overtime} گھنٹے۔`, longDay: () => 'دن میں صرف 24 گھنٹے ہیں۔',
  },
};
export const WORDS: Record<Language, Words> = { en, ur };
