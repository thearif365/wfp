import { csvCell, toCsv } from '@wfp/shared';
import { describe, expect, it } from 'vitest';

// Phase 10 security check: a cell that a spreadsheet would run as a formula is written as text.
describe('CSV cells', () => {
  it('stops formulas, keeps plain numbers as numbers', () => {
    for (const bad of ['=SUM(A1)', '+92 300', '-2+3', '@cmd', '\tx', '=HYPERLINK("http://x")']) expect(csvCell(bad).replace(/^"|"$/g, '').startsWith("'")).toBe(true);
    expect(csvCell(-1500)).toBe('-1500');
    expect(csvCell('-1500.50')).toBe('-1500.50');
    expect(csvCell('Aslam Khan')).toBe('Aslam Khan');
  });

  it('quotes commas, quotes and new lines', () => {
    expect(csvCell('Khan, Aslam')).toBe('"Khan, Aslam"');
    expect(csvCell('6" pipe')).toBe('"6"" pipe"');
    expect(toCsv([['a', null], [1, 'b\nc']])).toBe('a,\r\n1,"b\nc"');
  });
});
