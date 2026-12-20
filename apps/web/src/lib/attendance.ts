import type { CorrectionRow, CorrectionStatus, MarkShown, OvertimeRow, OvertimeStatus } from '@wfp/shared';

export const CORRECTIONS = '/api/v1/attendance/corrections';
export const OVERTIME = '/api/v1/attendance/overtime';
interface ListPage<T> { page: number; pageSize: number; total: number; rows: T[] }
export type CorrectionPage = ListPage<CorrectionRow>;
export type OvertimeList = ListPage<OvertimeRow> & { /** All of them together, not only this page. */ hours: number };

type Word = { text: string; tone: 'ok' | 'neutral' | 'warn' };
export const CORRECTION_WORDS: Record<CorrectionStatus, Word> = {
  pending: { text: 'Waiting', tone: 'warn' }, approved: { text: 'Corrected', tone: 'ok' }, refused: { text: 'Refused', tone: 'neutral' }, cancelled: { text: 'Withdrawn', tone: 'neutral' },
};
export const OVERTIME_WORDS: Record<OvertimeStatus, Word> = {
  none: { text: '', tone: 'neutral' }, pending: { text: 'Waiting', tone: 'warn' }, approved: { text: 'Approved', tone: 'ok' }, refused: { text: 'Refused', tone: 'neutral' },
};
/** "Half day, 4 h, overtime 1 h, Came late" */
export const markWords = (m: MarkShown | null) => (m ? [m.name, m.hours && `${m.hours} h`, m.overtime && `overtime ${m.overtime} h`, m.remarks].filter(Boolean).join(', ') : 'Not marked');
/** The register of the day a row is about. */
export const sheetLink = (r: { site: { id: string }; date: string; category: string }) => `/attendance/daily?${new URLSearchParams({ site: r.site.id, date: r.date, category: r.category })}`;
