import type { Language } from './language';
import type { CorrectionRow, CorrectionStatus, MarkShown, MonthDay, MonthPerson, OvertimeRow, OvertimeStatus, PendingRow, SheetRow, StatusMeaning } from '@wfp/shared';

export const CORRECTIONS = '/api/v1/attendance/corrections';
export const OVERTIME = '/api/v1/attendance/overtime';
export const DAYS = '/api/v1/attendance/days';
export const MONTH = '/api/v1/attendance/month';
export const PENDING = '/api/v1/attendance/pending';
interface ListPage<T> { page: number; pageSize: number; total: number; rows: T[] }
export type CorrectionPage = ListPage<CorrectionRow>;
export type OvertimeList = ListPage<OvertimeRow> & { /** All of them together, not only this page. */ hours: number };
export type DaysPage = ListPage<SheetRow>;
export type MonthPage = ListPage<MonthPerson> & { month: string; today: string; sites: { id: string; name: string }[] };
export type PendingPage = ListPage<PendingRow> & { from: string; to: string; counts: Record<PendingRow['due'], number> };

/** A state in English (`text`) and Urdu (`ur`), with its colour. */
type Word = { text: string; ur: string; tone: 'ok' | 'neutral' | 'warn' };
export const say = (w: Pick<Word, 'text' | 'ur'>, lang: Language = 'en') => (lang === 'ur' ? w.ur : w.text);
export const CORRECTION_WORDS: Record<CorrectionStatus, Word> = {
  pending: { text: 'Waiting', ur: 'منظوری باقی', tone: 'warn' }, approved: { text: 'Corrected', ur: 'درست کی گئی', tone: 'ok' }, refused: { text: 'Refused', ur: 'نامنظور', tone: 'neutral' }, cancelled: { text: 'Withdrawn', ur: 'واپس لے لی', tone: 'neutral' },
};
export const OVERTIME_WORDS: Record<OvertimeStatus, Word> = {
  none: { text: '', ur: '', tone: 'neutral' }, pending: { text: 'Waiting', ur: 'منظوری باقی', tone: 'warn' }, approved: { text: 'Approved', ur: 'منظور', tone: 'ok' }, refused: { text: 'Refused', ur: 'نامنظور', tone: 'neutral' },
};
/** The name of a mark in the language picked (the company's Urdu name when it gave one). */
export const markName = (m: Pick<MarkShown, 'name' | 'nameUr'>, lang: Language = 'en') => (lang === 'ur' && m.nameUr) || m.name;
/** "Half day, 4 h, overtime 1 h, Came late" */
export const markWords = (m: MarkShown | null, lang: Language = 'en') => {
  const ur = lang === 'ur';
  if (!m) return ur ? 'حاضری نہیں لگی' : 'Not marked';
  return [markName(m, lang), m.hours && (ur ? `${m.hours} گھنٹے` : `${m.hours} h`), m.overtime && (ur ? `اوور ٹائم ${m.overtime} گھنٹے` : `overtime ${m.overtime} h`), m.remarks].filter(Boolean).join(ur ? '، ' : ', ');
};
/** "8 present, 1 absent" on a sheet. Leave of every kind is one word. */
const COUNTED: [string, string, StatusMeaning[]][] = [['present', 'حاضر', ['present']], ['half day', 'آدھا دن', ['half']], ['absent', 'غیر حاضر', ['absent']], ['on leave', 'چھٹی پر', ['paid_leave', 'unpaid_leave', 'medical']], ['holiday', 'تعطیل', ['holiday']]];
export const countOf = (c: SheetRow['counts'], ...of: StatusMeaning[]) => of.reduce((n, m) => n + (c[m] ?? 0), 0);
export const countWords = (c: SheetRow['counts'], lang: Language = 'en') =>
  COUNTED.map(([word, ur, of]) => [countOf(c, ...of), lang === 'ur' ? ur : word] as const).filter(([n]) => n).map(([n, word]) => `${n} ${word}`).join(lang === 'ur' ? '، ' : ', ');

export const SHEET_WORDS: Record<SheetRow['state'], Word> = { draft: { text: 'Draft', ur: 'نامکمل', tone: 'warn' }, submitted: { text: 'Submitted', ur: 'جمع شدہ', tone: 'neutral' }, frozen: { text: 'Locked', ur: 'بند', tone: 'ok' } };
/** What is missing on a day, in one sentence. */
export const pendingWords = (r: Pick<PendingRow, 'state' | 'people' | 'marked'>, lang: Language = 'en') => (lang === 'ur' ? {
  new: 'ابھی نہیں لگی', draft: `نامکمل، ${r.people} میں سے ${r.marked} کی حاضری لگی`, reopened: 'دوبارہ کھولی گئی، ابھی جمع نہیں ہوئی', waiting: 'جمع شدہ، ایچ آر کی منظوری باقی',
  people: `جمع شدہ، ${r.people - r.marked} کی حاضری باقی`,
} : {
  new: 'Not entered', draft: `Draft, ${r.marked} of ${r.people} marked`, reopened: 'Opened again, not submitted yet', waiting: 'Submitted, waits for approval',
  people: `Submitted, ${r.people - r.marked} not marked`,
})[r.state];

/** One box of the month: the mark, and the overtime under it. */
export const dayCode = (d: MonthDay | null) => d?.mark?.code ?? '';
export const dayOvertime = (d: MonthDay | null) => (d?.mark?.overtime && d.mark.overtimeStatus !== 'refused' ? `+${d.mark.overtime}` : '');
const MONTHS = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ur: ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'],
};
export const monthName = (m: string, lang: Language = 'en') => `${MONTHS[lang][Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
/** "2026-12" moved by whole months. */
export const moveMonth = (m: string, by: number) => { const n = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + by; return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`; };
const WEEKDAY = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  ur: ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'],
};
export const weekdayOf = (iso: string, lang: Language = 'en') => WEEKDAY[lang][new Date(`${iso}T00:00:00Z`).getUTCDay()]!;

/** The register of the day a row is about. */
export const sheetLink = (r: { site: { id: string }; date: string; category: string }) => `/attendance/daily?${new URLSearchParams({ site: r.site.id, date: r.date, category: r.category })}`;
