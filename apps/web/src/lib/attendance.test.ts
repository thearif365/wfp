import type { MarkShown } from '@wfp/shared';
import { describe, expect, it } from 'vitest';
import { markWords, sheetLink } from './attendance';

const mark = (m: Partial<MarkShown>) => ({ name: 'Present', hours: 0, overtime: 0, remarks: null, ...m }) as MarkShown;

describe('corrections and overtime lists', () => {
  it('a mark in words has only what there is', () => {
    expect(markWords(mark({ name: 'Half day', hours: 4, overtime: 1, remarks: 'Came late' }))).toBe('Half day, 4 h, overtime 1 h, Came late');
    expect(markWords(mark({ name: 'Absent' }))).toBe('Absent');
    expect(markWords(null)).toBe('Not marked');
  });
  it('the date opens the register of that site, day and category', () => {
    expect(sheetLink({ site: { id: 's1' }, date: '2026-12-20', category: 'labor' })).toBe('/attendance/daily?site=s1&date=2026-12-20&category=labor');
  });
});
