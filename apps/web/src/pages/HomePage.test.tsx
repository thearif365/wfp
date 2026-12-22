import { describe, expect, it } from 'vitest';
import { weekday } from '@/components/TodayTag';
import { splitByReady } from '@/lib/nav';
import { siteNeeds } from './HomePage';
import { issuesOf, sheetWord } from './home/HrDashboard';

const person = (role: 'manager' | 'timekeeper', over = {}) => ({ id: role, role, name: 'A', toDate: null, needsRights: false, ...over });

describe('home page', () => {
  it('says what a site still needs', () => {
    expect(siteNeeds({ kind: 'site', people: [person('manager')] })).toBe('No timekeeper yet');
    expect(siteNeeds({ kind: 'site', people: [person('timekeeper', { toDate: '2026-01-01' })] })).toBe('No timekeeper yet');
    expect(siteNeeds({ kind: 'site', people: [person('timekeeper', { needsRights: true })] })).toBe('Timekeeper needs rights');
    expect(siteNeeds({ kind: 'site', people: [person('timekeeper')] })).toBeNull();
    expect(siteNeeds({ kind: 'head_office', people: [] })).toBeNull();
  });

  it('keeps pages of later phases apart', () => {
    const { ready, later } = splitByReady([{ key: 'a', label: 'A', items: [{ to: '/1', label: '1', icon: '' }, { to: '/2', label: '2', icon: '', note: 'P4' }] }, { key: 'b', label: 'B', items: [{ to: '/3', label: '3', icon: '', note: 'P7' }] }]);
    expect(ready.map((g) => g.items.map((i) => i.to))).toEqual([['/1']]);
    expect(later.map((g) => g.items.map((i) => i.to))).toEqual([['/2'], ['/3']]);
  });

  it('HR dashboard: says how far a sheet is and what waits at a site', () => {
    expect(sheetWord({ state: 'none', overdue: false })).toBeNull();
    expect(sheetWord({ state: 'done', overdue: false })).toEqual({ text: 'Sent', tone: 'ok' });
    expect(sheetWord({ state: 'draft', overdue: true })).toEqual({ text: 'Draft, late', tone: 'danger' });
    expect(sheetWord({ state: 'new', overdue: false })).toEqual({ text: 'Not started', tone: 'warn' });
    const issues = { corrections: 2, overtime: 1, medical: 0, overdue: 1 };
    expect(issuesOf({ kind: 'site', timekeepers: [], issues })).toEqual(['No timekeeper', '1 late sheet', '2 corrections', '1 overtime to approve']);
    expect(issuesOf({ kind: 'head_office', timekeepers: [], issues: { corrections: 0, overtime: 0, medical: 0, overdue: 0 } })).toEqual([]);
  });

  it('names the weekday of a date without shifting it', () => expect(weekday('2026-12-19')).toBe('Saturday'));
});
