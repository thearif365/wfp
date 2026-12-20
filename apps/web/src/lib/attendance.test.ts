import type { MarkShown, MonthDay } from '@wfp/shared';
import { describe, expect, it } from 'vitest';
import { countOf, countWords, dayCode, dayOvertime, markWords, monthName, moveMonth, pendingWords, sheetLink, weekdayOf } from './attendance';

const mark = (m: Partial<MarkShown>) => ({ name: 'Present', hours: 0, overtime: 0, remarks: null, ...m }) as MarkShown;

describe('corrections and overtime lists', () => {
  it('a mark in words has only what there is', () => {
    expect(markWords(mark({ name: 'Half day', hours: 4, overtime: 1, remarks: 'Came late' }))).toBe('Half day, 4 h, overtime 1 h, Came late');
    expect(markWords(mark({ name: 'Absent' }))).toBe('Absent');
    expect(markWords(null)).toBe('Not marked');
  });
  it('a sheet in words: only what there is, every kind of leave as one', () => {
    const c = { present: 8, absent: 1, medical: 1, paid_leave: 2 };
    expect(countWords(c)).toBe('8 present, 1 absent, 3 on leave');
    expect(countOf(c, 'half')).toBe(0);
  });
  it('a day of the month: the mark, and overtime unless it was refused', () => {
    const d = (overtime: number, overtimeStatus: string) => ({ siteId: 's', off: null, mark: { ...mark({ code: 'P', overtime }), meaning: 'present', overtimeStatus, draft: false } }) as MonthDay;
    expect([dayCode(d(2, 'approved')), dayOvertime(d(2, 'approved')), dayOvertime(d(1.5, 'pending')), dayOvertime(d(2, 'refused')), dayOvertime(d(0, 'none')), dayCode(null)]).toEqual(['P', '+2', '+1.5', '', '', '']);
  });
  it('months and weekdays', () => {
    expect([moveMonth('2026-12', 1), moveMonth('2026-01', -1), moveMonth('2026-05', -17)]).toEqual(['2027-01', '2025-12', '2024-12']);
    expect([monthName('2026-12'), weekdayOf('2026-12-20')]).toEqual(['December 2026', 'Sunday']);
  });
  it('says what is missing on a day', () => {
    expect((['new', 'draft', 'people'] as const).map((state) => pendingWords({ state, people: 8, marked: 6 }))).toEqual(['Not entered', 'Draft, 6 of 8 marked', 'Submitted, 2 not marked']);
  });
  it('the date opens the register of that site, day and category', () => {
    expect(sheetLink({ site: { id: 's1' }, date: '2026-12-20', category: 'labor' })).toBe('/attendance/daily?site=s1&date=2026-12-20&category=labor');
  });
});
