import { monthsBetween } from '@wfp/shared';
import { describe, expect, it } from 'vitest';
import { monthLabel, monthsBack, projectSums } from './ComparisonTable';

describe('site comparison helpers', () => {
  it('counts months across a year end without shifting them', () => {
    expect(monthsBetween('2025-11', '2026-02')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
    expect(monthsBetween('2026-03', '2026-02')).toEqual([]);
    expect(monthsBack('2026-02-28', 5)).toBe('2025-09-01');
    expect(monthsBack('2026-12-31', 0)).toBe('2026-12-01');
    expect(monthLabel('2026-03')).toBe('Mar 2026');
  });

  it('adds the sites of a project up in whole cents', () => {
    const m = (cost: number) => ({ labor: cost, staff: 0, overtime: 0.1, cost });
    const row = (a: number, b: number) => ({ project: null, site: { id: 'x', code: 'S', name: 'S', kind: 'site' as const }, months: [m(a), m(b)], total: m(a + b) });
    const s = projectSums([row(0.1, 0.2), row(0.2, 0.1)], 2);
    expect(s.months.map((x) => x.cost)).toEqual([0.3, 0.3]);
    expect(s.months[0]!.overtime).toBe(0.2);
    expect(s.total.cost).toBe(0.6);
  });
});
