import { addDays, salaryDivisor, staffPay, type DayKind, type PayEntry, type StaffDayIn, type StaffDayRules, type StaffPayIn } from '@wfp/shared';
import { describe, expect, it } from 'vitest';

// The staff salary sums, with no database: every option of the staff rules, and the example of the requirements (56,000).
const RULES: StaffDayRules = {
  standardHours: 8, halfPart: 0.5, overtimePaid: false, overtimeRate: { how: 'wage' }, multiplier: { workday: 1.5, holiday: 1.5 }, overtimeApproval: true,
  overtimeRounding: { how: 'none' }, drafts: 'wait', medicalPart: 1, weeklyPaid: true, publicPaid: true, noSheet: 'wait', betweenAbsences: false,
};
const WORK: DayKind = { kind: 'work' };
const SUNDAY: DayKind = { kind: 'weekly', holiday: null, paid: false };
const entry = (meaning: PayEntry['meaning'], more: Partial<PayEntry> = {}): PayEntry =>
  ({ state: 'submitted', code: meaning.slice(0, 2).toUpperCase(), meaning, hours: meaning === 'present' ? 8 : meaning === 'half' ? 4 : 0, overtime: 0, overtimeStatus: 'none', medicalPaid: false, ...more });

/** April 2026: 30 days, Sundays on 5, 12, 19 and 26. Everybody present on working days unless changed. */
const month = (change: (d: StaffDayIn, n: number) => Partial<StaffDayIn> = () => ({}), rules: Partial<StaffDayRules> = {}, start = '2026-04-01', length = 30): StaffDayIn[] =>
  Array.from({ length }, (_, i) => {
    const date = addDays(start, i), sunday = new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
    const d: StaffDayIn = { date, siteId: 'ho', projectId: null, employed: true, kind: sunday ? SUNDAY : WORK, entry: sunday ? null : entry('present'), salary: 60000, rules: { ...RULES, ...rules } };
    return { ...d, ...change(d, i + 1) };
  });
const run = (days: StaffDayIn[], more: Partial<StaffPayIn> = {}) =>
  staffPay({ days, divisor: { how: '30' }, partMonth: 'calendar', components: [], adjustments: [], advances: [], advancePercent: 50, rounding: { how: 'none' }, ...more });
const line = (out: ReturnType<typeof staffPay>, code: string) => out.lines.filter((l) => l.code === code).map((l) => [l.quantity, l.rate, l.amount]);
const on = (...days: number[]) => (_: StaffDayIn, n: number) => days.includes(n);

describe('the example of the requirements', () => {
  it('60,000 salary, 6 days of leave of which 4 are paid: 2 × 2,000 is deducted, net 56,000', () => {
    const days = month((d, n) => ([6, 7, 8, 9, 10, 11].includes(n) ? { entry: entry('paid_leave', { leaveOver: n > 9 }) } : {}));
    const out = run(days);
    expect(line(out, 'salary')).toEqual([[null, null, 60000]]);
    expect(line(out, 'extraLeave')).toEqual([[2, 2000, 4000]]);
    expect(out).toMatchObject({ gross: 60000, deductions: 4000, net: 56000, problems: [] });
  });
});

describe('staff.divisor: every option', () => {
  const days = month((d, n) => (n === 2 ? { entry: entry('absent') } : {}));
  it('30: a day is 2,000', () => expect(line(run(days), 'absence')).toEqual([[1, 2000, 2000]]));
  it('the days in the month: April has 30, so 2,000; March has 31, so 1,935.4839', () => {
    expect(line(run(days, { divisor: { how: 'calendar' } }), 'absence')).toEqual([[1, 2000, 2000]]);
    const march = month((d, n) => (n === 2 ? { entry: entry('absent') } : {}), {}, '2026-03-01', 31);
    expect(line(run(march, { divisor: { how: 'calendar' } }), 'absence')).toEqual([[1, 1935.4839, 1935.48]]);
  });
  it('the working days in the month: April has 26, so 2,307.6923', () => expect(line(run(days, { divisor: { how: 'working' } }), 'absence')).toEqual([[1, 2307.6923, 2307.69]]));
  it('another number: 25 makes a day 2,400', () => expect(line(run(days, { divisor: { how: 'own', days: 25 } }), 'absence')).toEqual([[1, 2400, 2400]]));
  it('salaryDivisor counts the working days of the month', () => expect(salaryDivisor({ how: 'working' }, month())).toBe(26));
});

describe('days', () => {
  it('absent and unpaid leave take a day; half a day takes the unpaid part; paid leave takes nothing', () => {
    const out = run(month((d, n) => ({ 1: { entry: entry('absent') }, 2: { entry: entry('unpaid_leave') }, 3: { entry: entry('half') }, 4: { entry: entry('paid_leave') } } as Record<number, Partial<StaffDayIn>>)[n] ?? {}, { halfPart: 0.6 }));
    expect([line(out, 'absence'), line(out, 'unpaidLeave'), line(out, 'half')]).toEqual([[[1, 2000, 2000]], [[1, 2000, 2000]], [[0.4, 2000, 800]]]);
    expect(out.net).toBe(60000 - 4800);
    expect(out.days.slice(0, 4).map((d) => d.part)).toEqual([0, 0, 0.6, 1]);
  });

  it('medical leave: paid days take nothing, unpaid days a whole day, part paid the rest', () => {
    const out = run(month((d, n) => (n === 1 ? { entry: entry('medical', { medicalPaid: true }) } : n === 2 ? { entry: entry('medical') } : n === 3 ? { entry: entry('medical', { medicalPaid: true }), rules: { ...d.rules, medicalPart: 0.75 } } : {})));
    expect(line(out, 'unpaidMedical')).toEqual([[1.25, 2000, 2500]]);
  });

  it('a salary changed inside the month: each salary for its own days; deductions at the salary of that day', () => {
    const out = run(month((d, n) => ({ ...(n >= 16 ? { salary: 66000 } : {}), ...(n === 20 ? { entry: entry('absent') } : {}) })));
    expect(line(out, 'salary')).toEqual([[15, null, 30000], [15, null, 33000]]);
    expect(line(out, 'absence')).toEqual([[1, 2200, 2200]]);
  });

  it('no salary: a problem that holds it up', () => {
    expect(run(month(() => ({ salary: null }))).problems.map((p) => p.kind)).toEqual(['noWage']);
  });

  it('a holiday mark on a working day is deducted and shown', () => {
    const out = run(month((d, n) => (n === 1 ? { entry: entry('holiday') } : {})));
    expect([line(out, 'absence'), out.problems.map((p) => p.kind)]).toEqual([[[1, 2000, 2000]], ['holidayMark']]);
  });
});

describe('staff.partMonth: joining or leaving inside the month, every option', () => {
  // Joins on 11 April: employed 20 of 30 days, 17 of them working days.
  const days = month((d, n) => (n < 11 ? { employed: false, entry: null } : {}));
  it('calendar (the starting value): salary × days employed ÷ days in the month', () => {
    expect(line(run(days), 'salary')).toEqual([[20, null, 40000]]);
  });
  it('divisor: days employed × salary ÷ divisor; with 30 it is 20 × 2,000', () => {
    expect(line(run(days, { partMonth: 'divisor' }), 'salary')).toEqual([[20, 2000, 40000]]);
  });
  it('divisor with the working days: only working days employed count, 17 × 60,000 ÷ 26', () => {
    expect(line(run(days, { partMonth: 'divisor', divisor: { how: 'working' } }), 'salary')).toEqual([[17, 2307.6923, 39230.77]]);
  });
  it('days before joining are not missing', () => expect(run(days).problems).toEqual([]));
});

describe('staff.noSheet: every option', () => {
  const days = month((d, n) => (n === 2 ? { entry: null } : {}));
  it('wait (the starting value): the day holds the payroll up, nothing is deducted', () => {
    const out = run(days);
    expect([out.problems.map((p) => p.kind), out.net]).toEqual([['missing'], 60000]);
  });
  it('present: the day counts as present', () => {
    const out = run(month((d, n) => (n === 2 ? { entry: null } : {}), { noSheet: 'present' }));
    expect([out.problems, out.net, out.days[1]!.note]).toEqual([[], 60000, 'Nothing entered: counted as present.']);
  });
});

describe('payroll.drafts for staff', () => {
  const draft = (how: string) => run(month((d, n) => (n === 2 ? { entry: entry('absent', { state: 'draft' }) } : {}), { drafts: how }));
  it('wait: counted as entered, and it holds the payroll up', () => expect([draft('wait').problems.map((p) => p.kind), draft('wait').net]).toEqual([['draft'], 58000]));
  it('count: counted as entered', () => expect([draft('count').problems, draft('count').net]).toEqual([[], 58000]));
  it('leave: counted as present now', () => expect([draft('leave').problems, draft('leave').net]).toEqual([[], 60000]));
});

describe('holidays: staff.holidays and staff.betweenAbsences, every option', () => {
  it('weekly and public holidays paid (the starting value): nothing taken', () => expect(run(month()).net).toBe(60000));
  it('weekly holidays unpaid: the 4 Sundays of April are taken', () => {
    expect(line(run(month(() => ({}), { weeklyPaid: false })), 'unpaidHolidays')).toEqual([[4, 2000, 8000]]);
  });
  it('public holidays unpaid, weekly paid: only the public holiday is taken', () => {
    const out = run(month((d, n) => (n === 3 ? { kind: { kind: 'public', holiday: 'Holiday', paid: true }, entry: null } : {}), { publicPaid: false }));
    expect(line(out, 'unpaidHolidays')).toEqual([[1, 2000, 2000]]);
  });
  // Absent Saturday 4 and Monday 6 April, around Sunday 5.
  const around = (rules: Partial<StaffDayRules>) => run(month((d, n) => (n === 4 || n === 6 ? { entry: entry('absent') } : {}), rules));
  it('a holiday between two absences stays paid (the starting value)', () => expect(line(around({}), 'absence')).toEqual([[2, 2000, 4000]]));
  it('or is deducted too', () => {
    const out = around({ betweenAbsences: true });
    expect([line(out, 'absence'), out.days[4]!.note]).toEqual([[[3, 2000, 6000]], 'A holiday between two absences: deducted.']);
  });
  it('absent on one side only: the holiday stays paid', () => {
    expect(line(run(month((d, n) => (n === 4 ? { entry: entry('absent') } : {}), { betweenAbsences: true })), 'absence')).toEqual([[1, 2000, 2000]]);
  });
});

describe('overtime for staff', () => {
  const days = (rules: Partial<StaffDayRules>) => month((d, n) => (n === 1 ? { entry: entry('present', { overtime: 2, overtimeStatus: 'approved' }) } : {}), rules);
  it('not paid (the starting value for staff)', () => expect(line(run(days({})), 'overtime')).toEqual([]));
  it('paid: salary ÷ divisor ÷ hours × multiplier, 2,000 ÷ 8 × 1.5 = 375 an hour', () => {
    expect(line(run(days({ overtimePaid: true })), 'overtime')).toEqual([[2, 375, 750]]);
  });
});

describe('allowances, advances and rounding work as for labor', () => {
  it('an allowance once a month, one for every day paid, an advance at most half the pay, rounding to 10', () => {
    const out = run(month((d, n) => (n === 1 ? { entry: entry('absent') } : {})), {
      components: [
        { id: 'c1', name: 'Mobile allowance', kind: 'allowance', basis: 'period', amount: 2500, from: '2026-01-01', to: null },
        { id: 'c2', name: 'Food allowance', kind: 'allowance', basis: 'day', amount: 100, from: '2026-04-01', to: null },
      ],
      advances: [{ id: 'a1', number: 'AD-1', due: 50000 }], rounding: { how: 'nearest', to: '10' },
    });
    // 60,000 + 2,500 + 29 days × 100 − 2,000 = 63,400; half is taken for the advance.
    expect(line(out, 'allowance')).toEqual([[1, 2500, 2500], [29, 100, 2900]]);
    expect(out).toMatchObject({ gross: 65400, deductions: 2000, advances: 31700, net: 31700 });
  });
});
