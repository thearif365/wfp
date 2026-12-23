import { comparePay, readOldPaySheet, sheetNumber, type NewPay } from '@wfp/shared';
import { describe, expect, it } from 'vitest';

// Phase 10, gap 2: the old wage sheet beside this payroll. Money in cents.
const person = (number: string, name: string, net: number, more: Partial<NewPay> = {}): NewPay => ({
  id: number, employeeId: number, number, cnic: null, name, days: 13, overtimeHours: 10, gross: net, deductions: 0, advances: 0, net, ...more,
});

describe('reading the old sheet', () => {
  it('finds the headings under a title, reads money with commas and Rs., and passes over totals and empty rows', () => {
    const s = readOldPaySheet([
      ['Tameer wage sheet 1 to 15 March'], [],
      ['Sr', 'Emp No', 'Worker Name', 'Days', 'OT Hrs', 'Gross', 'Net Payable'],
      [1, 'L-0001', 'Aslam Khan', 13, 10, '22,312.50', 'Rs. 22,312.50'],
      [2, 'L-0002', 'Bashir Ahmed', 12, 0, 18000, 17500],
      [3, '', 'Danish Ali', 12, 0, 18000, ''],
      [],
      ['', '', 'Total', '', '', '', 39812.5],
    ]);
    expect(s.headingRow).toBe(3);
    expect(s.columns).toEqual(['number', 'name', 'days', 'overtimeHours', 'gross', 'net']);
    expect(s.rows).toEqual([
      { row: 4, number: 'L-0001', name: 'Aslam Khan', net: 2231250, gross: 2231250, days: 13, overtimeHours: 10 },
      { row: 5, number: 'L-0002', name: 'Bashir Ahmed', net: 1750000, gross: 1800000, days: 12, overtimeHours: 0 },
    ]);
    expect(s.skipped).toEqual([6]);
  });

  it('says what to do when the sheet has no headings it knows, or a heading twice', () => {
    expect(() => readOldPaySheet([['a', 'b'], [1, 2]])).toThrow(/No headings found/);
    expect(() => readOldPaySheet([['Name', 'Net', 'Net pay'], ['A', 1, 1]])).toThrow(/Two columns mean "Net pay"/);
  });

  it('reads numbers as people write them', () => {
    expect(sheetNumber('1,500')).toBe(1500);
    expect(sheetNumber('PKR 2,000.25')).toBe(2000.25);
    expect(sheetNumber('(200)')).toBe(-200);
    expect(sheetNumber('-')).toBeNull();
    expect(sheetNumber('abc')).toBeNull();
  });
});

describe('comparing', () => {
  const now = [
    person('L-0001', 'Aslam Khan', 2231250, { gross: 2231250 }),
    person('L-0002', 'Bashir Ahmed', 1950000, { days: 13, overtimeHours: 0, gross: 1950000 }),
    person('L-0003', 'Danish Ali', 1800000, { cnic: '35202-1234567-1' }),
    person('L-0004', 'Ejaz Hussain', 1500000, { deductions: 50000 }),
    person('L-0005', 'Faisal Mehmood', 1000000),
  ];

  it('matches by number, then CNIC, then name; gives the difference and the reason', () => {
    const c = comparePay(now, [
      { row: 2, number: 'l-0001', net: 2231250 },
      { row: 3, number: 'L-0002', name: 'Bashir Ahmed', net: 1800000, days: 12, overtimeHours: 0 },
      { row: 4, cnic: '3520212345671', name: 'D. Ali', net: 1800000 },
      { row: 5, name: 'ejaz  hussain', net: 1550000, deductions: 0 },
      { row: 6, number: 'L-0099', name: 'Somebody Else', net: 500000 },
    ]);
    const of = (n: string) => c.rows.find((r) => r.now?.number === n || r.old?.number === n)!;
    expect(of('L-0001')).toMatchObject({ state: 'same', by: 'number', difference: 0, why: [] });
    expect(of('L-0002')).toMatchObject({ state: 'different', by: 'number', difference: 150000, figures: { days: 1 }, why: ['1 day more paid here'] });
    expect(of('L-0003')).toMatchObject({ state: 'same', by: 'cnic' });
    expect(of('L-0004')).toMatchObject({ state: 'different', by: 'name', difference: -50000, figures: { deductions: 50000 }, why: ['deductions 500 more here'] });
    expect(of('L-0099')).toMatchObject({ state: 'onlyOld', now: null });
    expect(of('L-0005')).toMatchObject({ state: 'onlyNew', old: null, why: ['not on the old sheet'] });
    expect(c.totals).toEqual({ old: 2231250 + 1800000 + 1800000 + 1550000 + 500000, now: 2231250 + 1950000 + 1800000 + 1500000 + 1000000, difference: 1000000 - 500000 + 150000 - 50000, same: 2, different: 2, onlyNew: 1, onlyOld: 1 });
  });

  it('counts a small difference as the same when asked, and calls a few paisa rounding', () => {
    const old = [{ row: 2, number: 'L-0001', net: 2231200 }];
    expect(comparePay(now.slice(0, 1), old).rows[0]).toMatchObject({ state: 'different', why: ['rounding: check the rounding rule'] });
    expect(comparePay(now.slice(0, 1), old, 100).rows[0]).toMatchObject({ state: 'same' });
  });

  it('does not guess between two people of the same name, and flags a person on the old sheet twice', () => {
    const twins = [person('L-1', 'Ali Raza', 100000), person('L-2', 'Ali Raza', 100000)];
    expect(comparePay(twins, [{ row: 2, name: 'Ali Raza', net: 100000 }]).rows[0]).toMatchObject({ state: 'onlyOld' });
    const c = comparePay(now.slice(0, 1), [{ row: 2, number: 'L-0001', net: 2231250 }, { row: 9, number: 'L-0001', net: 2231250 }]);
    expect(c.rows[1]).toMatchObject({ state: 'onlyOld', why: ['Aslam Khan is on the old sheet twice (row 2 too)'] });
  });

  it('explains a different rate when the days and hours are the same', () => {
    const r = comparePay([person('L-1', 'A', 2000000, { gross: 2000000 })], [{ row: 2, number: 'L-1', net: 1950000, gross: 1950000, days: 13, overtimeHours: 10 }]).rows[0]!;
    expect(r.why).toEqual(['gross pay 500 more here with the same days: check the wage or salary rate and allowances']);
  });
});
