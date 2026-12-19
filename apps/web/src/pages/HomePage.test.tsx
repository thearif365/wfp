import { describe, expect, it } from 'vitest';
import { weekday } from '@/components/TodayTag';
import { splitByReady } from '@/lib/nav';
import { siteNeeds } from './HomePage';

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

  it('names the weekday of a date without shifting it', () => expect(weekday('2026-12-19')).toBe('Saturday'));
});
