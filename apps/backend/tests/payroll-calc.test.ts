import { addDays, laborPay, presentAround, roundPay, type DayKind, type DayRules, type LaborPayIn, type PayDayIn, type PayEntry } from '@wfp/shared';
import { describe, expect, it } from 'vitest';

// The labor pay sums, with no database: every rule option, and the example of the requirements (22,312.50).
const RULES: DayRules = {
  standardHours: 8, halfPart: 0.5, overtimePaid: true, overtimeRate: { how: 'wage' }, multiplier: { workday: 1.5, holiday: 1.5 }, overtimeApproval: true,
  overtimeRounding: { how: 'none' }, holidayWork: { how: 'day' }, drafts: 'wait', medicalPart: 1,
};
const WORK: DayKind = { kind: 'work' };
const entry = (meaning: PayEntry['meaning'], more: Partial<PayEntry> = {}): PayEntry =>
  ({ state: 'submitted', code: meaning.slice(0, 2).toUpperCase(), meaning, hours: meaning === 'present' ? 8 : meaning === 'half' ? 4 : 0, overtime: 0, overtimeStatus: 'none', medicalPaid: false, ...more });
const day = (n: number, more: Partial<PayDayIn> = {}, rules: Partial<DayRules> = {}): PayDayIn => ({
  date: addDays('2026-03-01', n - 1), siteId: 's1', projectId: 'p1', employed: true, kind: WORK, entry: entry('present'), wage: 1500, ...more, rules: { ...RULES, ...rules },
});
const run = (days: PayDayIn[], more: Partial<LaborPayIn> = {}) => laborPay({ days, components: [], adjustments: [], advances: [], advancePercent: 50, rounding: { how: 'none' }, ...more });
const line = (out: ReturnType<typeof laborPay>, code: string) => out.lines.filter((l) => l.code === code);

describe('the example of the requirements', () => {
  // 13 days at 1,500, 10 hours of approved overtime, 8 standard hours, multiplier 1.5.
  const days = Array.from({ length: 13 }, (_, i) => day(i + 1, { entry: entry('present', { overtime: i < 10 ? 1 : 0, overtimeStatus: i < 10 ? 'approved' : 'none' }) }));

  it('gross 22,312.50: 19,500 for the days and 10 × 281.25 for overtime', () => {
    const out = run(days);
    expect(line(out, 'days')).toEqual([expect.objectContaining({ quantity: 13, rate: 1500, amount: 19500 })]);
    expect(line(out, 'overtime')).toEqual([expect.objectContaining({ quantity: 10, rate: 281.25, amount: 2812.5 })]);
    expect(out).toMatchObject({ gross: 22312.5, net: 22312.5, daysPaid: 13, overtimeHours: 10, problems: [] });
  });

  it('rounded to the nearest rupee it is 22,313, with a rounding line of 0.50', () => {
    const out = run(days, { rounding: { how: 'nearest', to: '1' } });
    expect(out.net).toBe(22313);
    expect(line(out, 'rounding')).toEqual([expect.objectContaining({ amount: 0.5 })]);
  });

  it('acceptance test 6: with a multiplier of 2 from day 6, overtime after it is paid at 375', () => {
    const changed = days.map((d, i) => (i >= 5 ? { ...d, rules: { ...d.rules, multiplier: { workday: 2, holiday: 2 } } } : d));
    const out = run(changed);
    expect(line(out, 'overtime').map((l) => [l.quantity, l.rate, l.amount])).toEqual([[5, 281.25, 1406.25], [5, 375, 1875]]);
    expect(out.gross).toBe(19500 + 1406.25 + 1875);
  });
});

describe('days', () => {
  it('half day pays the part of the rule; absent and unpaid leave nothing; paid leave a day', () => {
    const out = run([day(1, { entry: entry('half') }, { halfPart: 0.6 }), day(2, { entry: entry('absent') }), day(3, { entry: entry('unpaid_leave') }), day(4, { entry: entry('paid_leave') })]);
    expect(out.days.map((d) => d.part)).toEqual([0.6, 0, 0, 1]);
    expect(line(out, 'days')).toEqual([expect.objectContaining({ quantity: 0.6, amount: 900 })]);
    expect(line(out, 'leave')).toEqual([expect.objectContaining({ quantity: 1, amount: 1500 })]);
  });


  it('paid leave above the allowance of its month pays nothing, and says so', () => {
    const out = run([day(1, { entry: entry('paid_leave') }), day(2, { entry: entry('paid_leave', { leaveOver: true }) })]);
    expect([line(out, 'leave').map((l) => l.quantity), out.days[1]!.note]).toEqual([[1], 'Paid leave above the allowance: not paid.']);
  });
  it('medical leave pays only days the medical leave says are paid, the part of medical.pay', () => {
    const out = run([day(1, { entry: entry('medical', { medicalPaid: true }) }, { medicalPart: 0.5 }), day(2, { entry: entry('medical') })]);
    expect(line(out, 'medical')).toEqual([expect.objectContaining({ quantity: 0.5, amount: 750 })]);
  });

  it('a wage changed mid-period: each day its own wage', () => {
    const out = run([day(1), day(2), day(3, { wage: 1600 })]);
    expect(line(out, 'days').map((l) => [l.quantity, l.rate, l.amount])).toEqual([[2, 1500, 3000], [1, 1600, 1600]]);
  });

  it('days before joining or after leaving count for nothing and are not missing', () => {
    const out = run([day(1, { employed: false, entry: null }), day(2)]);
    expect(out.days[0]).toMatchObject({ state: 'none', part: 0 });
    expect(out.problems).toEqual([]);
  });

  it('a working day with nothing entered holds the payroll up; a holiday does not', () => {
    const out = run([day(1, { entry: null }), day(2, { entry: null, kind: { kind: 'weekly', holiday: null, paid: false } })]);
    expect(out.problems).toEqual([expect.objectContaining({ kind: 'missing', date: '2026-03-01' })]);
    expect(out.days.map((d) => d.state)).toEqual(['missing', 'missing']);
  });

  it('no wage: a problem that holds it up', () => {
    expect(run([day(1, { wage: null })]).problems).toEqual([expect.objectContaining({ kind: 'noWage' })]);
  });
});

describe('payroll.drafts: every option', () => {
  const draft = () => [day(1, { entry: entry('present', { state: 'draft' }) }), day(2)];
  it('wait (the starting value): counted, but it holds the payroll up', () => {
    const out = run(draft());
    expect(out.gross).toBe(3000);
    expect(out.problems).toEqual([expect.objectContaining({ kind: 'draft', date: '2026-03-01' })]);
  });
  it('count: counted as entered', () => {
    const out = run(draft().map((d) => ({ ...d, rules: { ...d.rules, drafts: 'count' } })));
    expect(out).toMatchObject({ gross: 3000, problems: [] });
  });
  it('leave: left out now, nothing paid for it, no problem', () => {
    const out = run(draft().map((d) => ({ ...d, rules: { ...d.rules, drafts: 'leave' } })));
    expect(out).toMatchObject({ gross: 1500, problems: [] });
    expect(out.days[0]).toMatchObject({ state: 'left', pay: 0 });
  });
});

describe('holidays', () => {
  const weekly = (paid: boolean | 'around'): DayKind => ({ kind: 'weekly', holiday: null, paid });
  it('weekly holiday unpaid, paid, or paid only when present around', () => {
    expect(run([day(1, { kind: weekly(false), entry: null })]).gross).toBe(0);
    expect(line(run([day(1, { kind: weekly(true), entry: null })]), 'holidays')).toEqual([expect.objectContaining({ quantity: 1, amount: 1500 })]);
    expect(run([day(1, { kind: weekly('around'), entry: null, aroundOk: true })]).gross).toBe(1500);
    const not = run([day(1, { kind: weekly('around'), entry: null, aroundOk: false })]);
    expect(not.gross).toBe(0);
    expect(not.days[0]!.note).toMatch(/before and after/);
  });

  it('a public holiday marked as a holiday is paid when the rules say so', () => {
    const pub: DayKind = { kind: 'public', holiday: 'Labour Day', paid: true };
    expect(run([day(1, { kind: pub, entry: entry('holiday') })]).gross).toBe(1500);
    expect(run([day(1, { kind: { ...pub, paid: false }, entry: entry('holiday') })]).gross).toBe(0);
  });

  it('a holiday mark on a working day pays nothing and is shown', () => {
    const out = run([day(1, { entry: entry('holiday') })]);
    expect(out.gross).toBe(0);
    expect(out.problems).toEqual([expect.objectContaining({ kind: 'holidayMark' })]);
  });

  it('work on a holiday: a day, a day multiplied, or all hours as overtime at the holiday multiplier', () => {
    const sunday = (holidayWork: DayRules['holidayWork']) => day(1, { kind: weekly(false), entry: entry('present', { overtime: 2, overtimeStatus: 'approved' }) }, { holidayWork, multiplier: { workday: 1.5, holiday: 2 } });
    const asDay = run([sunday({ how: 'day' })]);
    expect(line(asDay, 'holidayWork')).toEqual([expect.objectContaining({ quantity: 1, rate: 1500 })]);
    expect(line(asDay, 'overtime')).toEqual([expect.objectContaining({ quantity: 2, rate: 375, amount: 750 })]);
    expect(line(run([sunday({ how: 'times', times: 2 })]), 'holidayWork')).toEqual([expect.objectContaining({ quantity: 1, rate: 3000, amount: 3000 })]);
    const asOvertime = run([sunday({ how: 'overtime' })]);
    expect(line(asOvertime, 'holidayWork')).toEqual([]);
    expect(line(asOvertime, 'overtime')).toEqual([expect.objectContaining({ quantity: 10, rate: 375, amount: 3750 })]);
  });

  it('presentAround looks for the nearest working day on each side', () => {
    const work = (d: string) => !['2026-03-01', '2026-03-08'].includes(d);
    const at = new Map([['2026-02-28', true], ['2026-03-02', true]]);
    expect(presentAround('2026-03-01', work, (d) => at.get(d) ?? null, addDays)).toBe(true);
    at.set('2026-03-02', false);
    expect(presentAround('2026-03-01', work, (d) => at.get(d) ?? null, addDays)).toBe(false);
  });
});

describe('overtime: every option', () => {
  const ot = (more: Partial<PayEntry>, rules: Partial<DayRules> = {}) => run([day(1, { entry: entry('present', { overtime: 2, ...more }) }, rules)]);
  it('waiting for approval or refused: not paid; waiting is shown', () => {
    const waiting = ot({ overtimeStatus: 'pending' });
    expect(waiting.gross).toBe(1500);
    expect(waiting.problems).toEqual([expect.objectContaining({ kind: 'overtime' })]);
    expect(ot({ overtimeStatus: 'refused' })).toMatchObject({ gross: 1500, problems: [] });
  });
  it('no approval needed: paid as entered', () => {
    expect(ot({ overtimeStatus: 'none' }, { overtimeApproval: false }).gross).toBe(1500 + 562.5);
  });
  it('not paid at all', () => {
    expect(ot({ overtimeStatus: 'approved' }, { overtimePaid: false }).gross).toBe(1500);
  });
  it('a fixed amount an hour', () => {
    expect(line(ot({ overtimeStatus: 'approved' }, { overtimeRate: { how: 'fixed', amount: 200 } }), 'overtime')).toEqual([expect.objectContaining({ rate: 200, amount: 400 })]);
  });
  it('rounding of hours: 1h20 to the nearest 30 minutes is 1h30; down to full 60 is 1h', () => {
    expect(ot({ overtime: 1 + 20 / 60, overtimeStatus: 'approved' }, { overtimeRounding: { how: 'nearest', minutes: '30' } }).overtimeHours).toBe(1.5);
    expect(ot({ overtime: 1 + 20 / 60, overtimeStatus: 'approved' }, { overtimeRounding: { how: 'down', minutes: '60' } }).overtimeHours).toBe(1);
  });
});

describe('allowances, deductions, one-off amounts and advances', () => {
  const ten = Array.from({ length: 10 }, (_, i) => day(i + 1));
  it('an allowance for every day paid counts the paid days inside its dates; one a period once', () => {
    const out = run([...ten.slice(0, 9), day(10, { entry: entry('absent') })], {
      components: [
        { id: 'c1', name: 'Food allowance', kind: 'allowance', basis: 'day', amount: 150, from: '2026-03-03', to: null },
        { id: 'c2', name: 'Mess charges', kind: 'deduction', basis: 'period', amount: 1000, from: '2026-01-01', to: null },
        { id: 'c3', name: 'Old', kind: 'allowance', basis: 'period', amount: 50, from: '2026-01-01', to: '2026-02-28' },
      ],
    });
    expect(line(out, 'allowance')).toEqual([expect.objectContaining({ label: 'Food allowance', quantity: 7, amount: 1050, refId: 'c1' })]);
    expect(line(out, 'deduction')).toEqual([expect.objectContaining({ label: 'Mess charges', quantity: 1, amount: 1000 })]);
    expect(out).toMatchObject({ gross: 13500 + 1050, deductions: 1000, net: 13550 });
  });

  it('one-off amounts are added or taken', () => {
    const out = run(ten, { adjustments: [{ id: 'a1', label: 'Bonus', kind: 'earning', amount: 500 }, { id: 'a2', label: 'Lost helmet', kind: 'deduction', amount: 800 }] });
    expect(out).toMatchObject({ gross: 15500, deductions: 800, net: 14700 });
  });

  it('advances take at most the share of payroll.advances, oldest first; the rest stays owing', () => {
    const out = run(ten, { advances: [{ id: 'x', number: 'AD-1', due: 5000 }, { id: 'y', number: 'AD-2', due: 5000 }], advancePercent: 50 });
    expect(line(out, 'advance').map((l) => [l.label, l.amount])).toEqual([['Advance AD-1', 5000], ['Advance AD-2', 2500]]);
    expect(out).toMatchObject({ advances: 7500, net: 7500 });
  });

  it('deductions above the pay: the pay stops at zero, nothing is taken for advances, and it is shown', () => {
    const out = run([day(1)], { components: [{ id: 'm', name: 'Mess charges', kind: 'deduction', basis: 'period', amount: 2000, from: '2026-01-01', to: null }],
      advances: [{ id: 'x', number: 'AD-1', due: 100 }] });
    expect(out).toMatchObject({ net: 0, short: 500, advances: 0 });
    expect(out.problems).toEqual([expect.objectContaining({ kind: 'short' })]);
  });
});

describe('payroll.rounding: every option', () => {
  it('none, nearest 1, 5 or 10, and always down', () => {
    expect(roundPay(1234.5, { how: 'none' })).toBe(1234.5);
    expect(roundPay(1234.5, { how: 'nearest', to: '1' })).toBe(1235);
    expect(roundPay(1232.5, { how: 'nearest', to: '5' })).toBe(1235);
    expect(roundPay(1232.49, { how: 'nearest', to: '5' })).toBe(1230);
    expect(roundPay(1235, { how: 'nearest', to: '10' })).toBe(1240);
    expect(roundPay(1239.99, { how: 'down', to: '10' })).toBe(1230);
  });
});
