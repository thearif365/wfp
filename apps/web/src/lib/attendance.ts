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

type Word = { text: string; tone: 'ok' | 'neutral' | 'warn' };
export const CORRECTION_WORDS: Record<CorrectionStatus, Word> = {
  pending: { text: 'Waiting', tone: 'warn' }, approved: { text: 'Corrected', tone: 'ok' }, refused: { text: 'Refused', tone: 'neutral' }, cancelled: { text: 'Withdrawn', tone: 'neutral' },
};
export const OVERTIME_WORDS: Record<OvertimeStatus, Word> = {
  none: { text: '', tone: 'neutral' }, pending: { text: 'Waiting', tone: 'warn' }, approved: { text: 'Approved', tone: 'ok' }, refused: { text: 'Refused', tone: 'neutral' },
};
/** "Half day, 4 h, overtime 1 h, Came late" */
export const markWords = (m: MarkShown | null) => (m ? [m.name, m.hours && `${m.hours} h`, m.overtime && `overtime ${m.overtime} h`, m.remarks].filter(Boolean).join(', ') : 'Not marked');
/** "8 present, 1 absent" on a sheet. Leave of every kind is one word. */
const COUNTED: [string, StatusMeaning[]][] = [['present', ['present']], ['half day', ['half']], ['absent', ['absent']], ['on leave', ['paid_leave', 'unpaid_leave', 'medical']], ['holiday', ['holiday']]];
export const countOf = (c: SheetRow['counts'], ...of: StatusMeaning[]) => of.reduce((n, m) => n + (c[m] ?? 0), 0);
export const countWords = (c: SheetRow['counts']) => COUNTED.map(([word, of]) => [countOf(c, ...of), word] as const).filter(([n]) => n).map(([n, word]) => `${n} ${word}`).join(', ');

export const SHEET_WORDS: Record<SheetRow['state'], Word> = { draft: { text: 'Draft', tone: 'warn' }, submitted: { text: 'Submitted', tone: 'neutral' }, frozen: { text: 'Locked', tone: 'ok' } };
/** What is missing on a day, in one sentence. */
export const pendingWords = (r: Pick<PendingRow, 'state' | 'people' | 'marked'>) => ({
  new: 'Not entered', draft: `Draft, ${r.marked} of ${r.people} marked`, reopened: 'Opened again, not submitted yet', waiting: 'Submitted, waits for approval',
  people: `Submitted, ${r.people - r.marked} not marked`,
}[r.state]);

/** One box of the month: the mark, and the overtime under it. */
export const dayCode = (d: MonthDay | null) => d?.mark?.code ?? '';
export const dayOvertime = (d: MonthDay | null) => (d?.mark?.overtime && d.mark.overtimeStatus !== 'refused' ? `+${d.mark.overtime}` : '');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
/** "2026-12" moved by whole months. */
export const moveMonth = (m: string, by: number) => { const n = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + by; return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`; };
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayOf = (iso: string) => WEEKDAY[new Date(`${iso}T00:00:00Z`).getUTCDay()]!;

/** The register of the day a row is about. */
export const sheetLink = (r: { site: { id: string }; date: string; category: string }) => `/attendance/daily?${new URLSearchParams({ site: r.site.id, date: r.date, category: r.category })}`;
