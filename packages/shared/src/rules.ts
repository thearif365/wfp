import { addDays, isIsoDate } from './dates';
import type { EmployeeCategory } from './employees';

/**
 * HR and payroll rules. THE VALUES ARE DATA (table `rules`, with from and to dates); this file lists which rules exist, what can be
 * chosen, and the value that counts while nobody has set one. Code asks `ruleFor(rows, key, who, date)`, never a constant.
 * Who wins: one person, site, project, labor or staff, whole company, starting value. At a site or project, a rule for labor or
 * staff wins over one for everybody there.
 */
export type RuleScope = 'company' | 'project' | 'site' | 'employee';
export type RuleValue = Record<string, string | number | boolean | number[]>;
export type RuleStatus = 'active' | 'replaced' | 'removed';
/** A change that waits for a yes or no. It counts for nothing until it is approved. */
export type RuleRequestAction = 'set' | 'end' | 'remove';
export type RuleRequestStatus = 'pending' | 'approved' | 'refused' | 'cancelled';

export interface RuleField {
  key: string;
  label: string;
  /** `days` = days of the week, 0 = Sunday. `monthDays` = typed like "1, 11, 21". */
  type: 'number' | 'choice' | 'yesno' | 'days' | 'time' | 'date' | 'monthDays';
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  /** Whole numbers only, unless decimals are allowed. */
  decimals?: number;
  unit?: string;
  /** Asked only while other boxes have these answers; otherwise it is left out of the value. */
  when?: Record<string, (string | boolean)[]>;
}

export interface RuleDef {
  key: string;
  section: string;
  question: string;
  help?: string;
  fields: RuleField[];
  /** day: asked for each attendance date. period: asked once, for the first day of the pay period. now: asked on the day somebody asks or decides. */
  timing: 'day' | 'period' | 'now';
  /** About the company's way of working, not about a person: never apart for labor and staff. */
  everybody?: boolean;
  /** Only labor or only staff; both when left out. */
  category?: EmployeeCategory;
  scopes: readonly RuleScope[];
  start: RuleValue | Record<EmployeeCategory, RuleValue>;
  /** The value in a few words, for lists and paper. */
  say: (v: RuleValue) => string;
  /** Always has a value of its own: it cannot have a last day (pay schedules: no gap between periods). */
  noEnd?: boolean;
}

const ALL = ['company', 'project', 'site', 'employee'] as const;
const PLACES = ['company', 'project', 'site'] as const;
const COMPANY = ['company'] as const;
const LOG = 'The log always shows when both were the same person.';
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekdayOptions = WEEKDAYS.map((label, i) => ({ value: String(i), label }));

const n = (v: unknown) => String(Number(v));
const days = (v: unknown) => `${n(v)} ${Number(v) === 1 ? 'day' : 'days'}`;
const choice = (key: string, label: string, options: [string, string][], when?: RuleField['when']): RuleField =>
  ({ key, label, type: 'choice', options: options.map(([value, l]) => ({ value, label: l })), when });
const pickSay = (f: RuleField, v: RuleValue) => f.options!.find((o) => o.value === v[f.key])?.label ?? '';

/** A rule answered with yes or no. */
const yesNo = (key: string, section: string, question: string, start: boolean | [boolean, boolean], more: Partial<RuleDef> = {}): RuleDef => ({
  key, section, question, timing: 'day', scopes: PLACES, fields: [{ key: 'yes', label: 'Answer', type: 'yesno' }],
  start: Array.isArray(start) ? { labor: { yes: start[0] }, staff: { yes: start[1] } } : { yes: start }, say: (v) => (v.yes ? 'Yes' : 'No'), ...more,
});
/** A rule with one list to pick from. */
const pickOne = (key: string, section: string, question: string, options: [string, string][], start: string, more: Partial<RuleDef> = {}): RuleDef => {
  const f = choice('how', 'Answer', options);
  return { key, section, question, timing: 'day', scopes: PLACES, fields: [f], start: { how: start }, say: (v) => pickSay(f, v), ...more };
};

const halfHow = choice('when', 'The sheet is locked', [['submit', 'As soon as it is submitted'], ['approval', 'When HR approves it'], ['hours', 'Some hours after it is submitted']]);
const leaveUnused = choice('how', 'Days not used', [['expires', 'Expire at the end of the month'], ['carry', 'Carry forward']]);

export const RULES: RuleDef[] = [
  // ---- Attendance and hours ----
  { key: 'hours.standard', section: 'Attendance', question: 'How long is a full working day?', timing: 'day', scopes: ALL,
    help: 'Overtime starts after these hours, and the hourly rate comes from them.',
    fields: [{ key: 'hours', label: 'Hours', type: 'number', min: 1, max: 24, decimals: 2, unit: 'hours' }], start: { hours: 8 }, say: (v) => `${n(v.hours)} hours` },
  { key: 'week.holidays', section: 'Attendance', question: 'Which days are the weekly holiday?', timing: 'day', scopes: ALL,
    fields: [{ key: 'days', label: 'Weekly holiday', type: 'days' }], start: { days: [0] },
    say: (v) => ((v.days as number[]).length ? (v.days as number[]).map((d) => WEEKDAYS[d]).join(', ') : 'No weekly holiday') },
  pickOne('week.both', 'Attendance', 'A public holiday falls on the weekly holiday: which one counts?', [['weekly', 'The weekly holiday'], ['public', 'The public holiday']], 'weekly', { scopes: ALL, help: 'It matters where one of them is paid and the other is not.' }),
  { key: 'attendance.halfDay', section: 'Attendance', question: 'Can someone be marked for half a day?', timing: 'day', scopes: PLACES,
    fields: [{ key: 'allowed', label: 'Half day', type: 'yesno' }, { key: 'part', label: 'Part of the day that is paid', type: 'number', min: 1, max: 99, unit: '%', when: { allowed: [true] } }],
    start: { allowed: true, part: 50 }, say: (v) => (v.allowed ? `Yes, ${n(v.part)}% is paid` : 'No') },
  pickOne('attendance.expected', 'Attendance', 'Which days need an attendance sheet?', [['work', 'Every day, except when everybody has a holiday'], ['all', 'Every day, holidays too'], ['none', 'No day']], 'work',
    { help: 'A day that needs one and has none is listed under Pending Submissions. For a site that does not use the register yet, pick "No day".' }),
  { key: 'attendance.deadline', section: 'Attendance', question: 'Until when can a day be submitted on time?', timing: 'day', scopes: PLACES,
    fields: [{ key: 'days', label: 'Days after', type: 'number', min: 0, max: 31, unit: 'days (0 = the same day)' }, { key: 'time', label: 'Time', type: 'time' }],
    start: { days: 1, time: '12:00' }, say: (v) => `${v.days === 0 ? 'The same day' : v.days === 1 ? 'The next day' : `${n(v.days)} days later`}, ${String(v.time)}` },
  pickOne('attendance.late', 'Attendance', 'What happens with a sheet after that?', [['allowed', 'It is accepted and marked late'], ['hr', 'HR must accept it'], ['refused', 'It is refused; HR enters the day']], 'allowed'),
  { key: 'attendance.lock', section: 'Attendance', question: 'When is a submitted sheet locked?', timing: 'day', scopes: PLACES, help: 'After that the timekeeper can only ask for a correction.',
    fields: [halfHow, { key: 'hours', label: 'Hours after submitting', type: 'number', min: 1, max: 168, unit: 'hours', when: { when: ['hours'] } }],
    start: { when: 'submit' }, say: (v) => (v.when === 'hours' ? `${n(v.hours)} hours after it is submitted` : pickSay(halfHow, v)) },
  yesNo('attendance.correctionApproval', 'Attendance', 'Does a correction need approval?', true),
  yesNo('attendance.showWage', 'Attendance', 'Show the daily wage on the attendance register?', true, { help: 'Only to people who may see wages.' }),

  // ---- Overtime: labor and staff start with different values ----
  yesNo('overtime.paid', 'Overtime', 'Is overtime paid?', [true, false], { scopes: ALL }),
  { key: 'overtime.rate', section: 'Overtime', question: 'What is one hour of overtime worth?', timing: 'day', scopes: ALL,
    fields: [choice('how', 'Hourly rate', [['wage', 'Daily pay ÷ working hours × multiplier'], ['fixed', 'A fixed amount']]), { key: 'amount', label: 'Amount per hour', type: 'number', min: 0.01, max: 1_000_000, decimals: 2, when: { how: ['fixed'] } }],
    start: { how: 'wage' }, say: (v) => (v.how === 'fixed' ? `${Number(v.amount).toLocaleString('en')} per hour` : 'Daily pay ÷ working hours × multiplier') },
  { key: 'overtime.multiplier', section: 'Overtime', question: 'By how much is the hourly pay multiplied?', timing: 'day', scopes: ALL, help: 'Not used where overtime is a fixed amount.',
    fields: [{ key: 'workday', label: 'On a working day', type: 'number', min: 0.1, max: 10, decimals: 3, unit: 'times' }, { key: 'holiday', label: 'On a holiday', type: 'number', min: 0.1, max: 10, decimals: 3, unit: 'times' }],
    start: { workday: 1.5, holiday: 1.5 }, say: (v) => (v.workday === v.holiday ? `× ${n(v.workday)}` : `× ${n(v.workday)}, on a holiday × ${n(v.holiday)}`) },
  { key: 'overtime.most', section: 'Overtime', question: 'How much overtime can be entered for one day?', timing: 'day', scopes: ALL,
    fields: [{ key: 'limited', label: 'There is a limit', type: 'yesno' }, { key: 'hours', label: 'At most', type: 'number', min: 0.25, max: 23, decimals: 2, unit: 'hours', when: { limited: [true] } }],
    start: { limited: true, hours: 4 }, say: (v) => (v.limited ? `At most ${n(v.hours)} hours` : 'No limit') },
  yesNo('overtime.approval', 'Overtime', 'Does overtime need approval by HR?', true),
  { key: 'overtime.rounding', section: 'Overtime', question: 'How are overtime hours rounded?', timing: 'day', scopes: PLACES,
    fields: [choice('how', 'Rounding', [['none', 'Not rounded'], ['nearest', 'To the nearest'], ['down', 'Down to full']]), choice('minutes', 'Steps of', [['15', '15 minutes'], ['30', '30 minutes'], ['60', '60 minutes']], { how: ['nearest', 'down'] })],
    start: { how: 'none' }, say: (v) => (v.how === 'none' ? 'Not rounded' : `${v.how === 'down' ? 'Down to full' : 'To the nearest'} ${String(v.minutes)} minutes`) },

  // ---- Labor pay ----
  { key: 'labor.schedule', section: 'Labor pay', question: 'When are workers paid?', timing: 'period', category: 'labor', scopes: COMPANY, noEnd: true, help: 'A new schedule starts on the first day of a pay period.',
    fields: [choice('how', 'Pay periods', [['halves', 'Twice a month'], ['weekly', 'Every week'], ['twoweeks', 'Every two weeks'], ['monthly', 'Every month'], ['own', 'On days of the month you choose']]),
      { key: 'firstEnds', label: 'The first half ends on day', type: 'number', min: 1, max: 27, when: { how: ['halves'] } },
      { key: 'weekday', label: 'The week starts on', type: 'choice', options: weekdayOptions, when: { how: ['weekly'] } },
      { key: 'anchor', label: 'First day of any one period', type: 'date', when: { how: ['twoweeks'] } },
      { key: 'startDay', label: 'The month starts on day', type: 'number', min: 1, max: 28, when: { how: ['monthly'] } },
      { key: 'days', label: 'Periods start on days', type: 'monthDays', when: { how: ['own'] } }],
    start: { how: 'halves', firstEnds: 15 },
    say: (v) => (v.how === 'halves' ? `Twice a month: 1 to ${n(v.firstEnds)}, then to the month end` : v.how === 'weekly' ? `Every week, from ${WEEKDAYS[Number(v.weekday)]}` : v.how === 'twoweeks' ? 'Every two weeks'
      : v.how === 'monthly' ? monthSay(v) : `Periods start on ${(v.days as number[]).join(', ')}`) },
  pickOne('labor.weeklyHoliday', 'Labor pay', 'Is the weekly holiday paid to workers?', [['unpaid', 'No'], ['paid', 'Yes'], ['around', 'Only if present the working day before and after']], 'unpaid', { category: 'labor', scopes: ALL }),
  yesNo('labor.publicHoliday', 'Labor pay', 'Are public holidays paid to workers?', true, { category: 'labor', scopes: ALL }),
  { key: 'labor.holidayWork', section: 'Labor pay', question: 'What does a worker get for working on a holiday?', timing: 'day', category: 'labor', scopes: ALL,
    fields: [choice('how', 'Pay', [['day', "A normal day's wage"], ['times', "A day's wage, multiplied"], ['overtime', 'All hours count as overtime']]), { key: 'times', label: 'Multiplied by', type: 'number', min: 0.1, max: 10, decimals: 3, unit: 'times', when: { how: ['times'] } }],
    start: { how: 'day' }, say: (v) => (v.how === 'times' ? `A day's wage × ${n(v.times)}` : v.how === 'day' ? "A normal day's wage" : 'All hours count as overtime') },

  // ---- Staff pay ----
  { key: 'staff.schedule', section: 'Staff pay', question: 'When does the salary month start?', timing: 'period', category: 'staff', scopes: COMPANY, noEnd: true, help: 'A new schedule starts on the first day of a pay period.',
    fields: [{ key: 'startDay', label: 'On day of the month', type: 'number', min: 1, max: 28 }], start: { startDay: 1 }, say: (v) => monthSay(v) },
  { key: 'staff.divisor', section: 'Staff pay', question: 'By what is a salary divided to get one day?', timing: 'period', category: 'staff', scopes: ALL,
    fields: [choice('how', 'Divide by', [['30', '30'], ['calendar', 'The days in the month'], ['working', 'The working days in the month'], ['own', 'Another number']]), { key: 'days', label: 'Days', type: 'number', min: 1, max: 31, decimals: 2, when: { how: ['own'] } }],
    start: { how: '30' }, say: (v) => (v.how === 'own' ? n(v.days) : v.how === '30' ? '30' : v.how === 'calendar' ? 'The days in the month' : 'The working days in the month') },
  { key: 'staff.holidays', section: 'Staff pay', question: 'Are holidays paid to staff?', timing: 'day', category: 'staff', scopes: ALL,
    fields: [{ key: 'weekly', label: 'Weekly holidays', type: 'yesno' }, { key: 'public', label: 'Public holidays', type: 'yesno' }],
    start: { weekly: true, public: true }, say: (v) => (v.weekly === v.public ? (v.weekly ? 'Yes' : 'No') : `Weekly: ${v.weekly ? 'yes' : 'no'}, public: ${v.public ? 'yes' : 'no'}`) },
  pickOne('staff.partMonth', 'Staff pay', 'How is part of a month worked out, for someone who joins or leaves?', [['calendar', 'Salary × days employed ÷ days in the month'], ['divisor', 'Days employed × the salary of one day']], 'calendar', { timing: 'period', category: 'staff', scopes: ALL }),
  pickOne('staff.noSheet', 'Staff pay', 'A working day has nothing entered for a staff member: what does the payroll do?', [['wait', 'It waits until the day is entered'], ['present', 'It counts the day as present']], 'wait',
    { category: 'staff', scopes: ALL, help: 'For Head Office staff whose attendance is not entered every day, pick "counts the day as present": only absences and leave are deducted.' }),
  pickOne('staff.betweenAbsences', 'Staff pay', 'Is a holiday between two days of absence also deducted?', [['no', 'No, the holiday stays paid'], ['yes', 'Yes, it is deducted too']], 'no',
    { category: 'staff', scopes: ALL, help: 'Absent on the working day before and the working day after a weekly or public holiday.' }),

  // ---- Leave ----
  { key: 'leave.monthly', section: 'Leave', question: 'How many days of paid leave a month?', timing: 'period', scopes: ALL,
    fields: [{ key: 'days', label: 'Days a month', type: 'number', min: 0, max: 31, decimals: 2, unit: 'days' }], start: { labor: { days: 0 }, staff: { days: 4 } }, say: (v) => (v.days === 0 ? 'None' : days(v.days)) },
  { key: 'leave.unused', section: 'Leave', question: 'What happens with paid leave that is not used?', timing: 'period', scopes: ALL,
    fields: [leaveUnused, { key: 'limited', label: 'There is a limit', type: 'yesno', when: { how: ['carry'] } }, { key: 'most', label: 'At most', type: 'number', min: 1, max: 365, decimals: 2, unit: 'days', when: { how: ['carry'], limited: [true] } }],
    start: { how: 'expires' }, say: (v) => (v.how === 'expires' ? 'It expires at the end of the month' : v.limited ? `It carries forward, at most ${days(v.most)}` : 'It carries forward') },
  pickOne('leave.extra', 'Leave', 'What about leave above the allowance?', [['unpaid', 'It is unpaid'], ['next', "It is taken from next month's leave"], ['refused', 'It is refused']], 'unpaid', { timing: 'period', scopes: ALL }),
  yesNo('leave.approval', 'Leave', 'Does leave need approval?', true),
  pickOne('leave.holidays', 'Leave', 'Do holidays inside a leave count as leave days?', [['no', 'No, only working days count'], ['sandwich', 'Only when there is leave on both sides'], ['all', 'Yes, every day counts']], 'no',
    { scopes: ALL, help: 'Weekly and public holidays. A holiday that does not count keeps its own mark on the register.' }),
  pickOne('leave.overMarks', 'Leave', 'Leave is approved for days that are already marked: what happens?', [['replace', 'The leave replaces the mark'], ['correct', 'Whoever approves must correct those days first']], 'replace',
    { timing: 'now', help: 'Locked days too. The log keeps the old mark, and whoever approves sees which marks were replaced.' }),
  yesNo('leave.fixed', 'Leave', 'Is a day of leave or medical leave fixed on the register for the timekeeper?', true,
    { help: 'If not, the timekeeper can change it: the leave is then shorter by that day. People who may change leave (or medical leave) can always change it.' }),

  // ---- Medical leave ----
  { key: 'medical.pay', section: 'Medical leave', question: 'Is medical leave paid?', timing: 'day', scopes: ALL,
    fields: [choice('how', 'Pay', [['paid', 'Yes'], ['part', 'In part'], ['unpaid', 'No']]), { key: 'part', label: 'Part that is paid', type: 'number', min: 1, max: 99, unit: '%', when: { how: ['part'] } },
      choice('per', 'Limit', [['year', 'Days a year'], ['month', 'Days a month'], ['none', 'No limit']], { how: ['paid', 'part'] }), { key: 'days', label: 'Days', type: 'number', min: 0.5, max: 365, decimals: 2, unit: 'days', when: { how: ['paid', 'part'], per: ['year', 'month'] } }],
    start: { labor: { how: 'unpaid' }, staff: { how: 'paid', per: 'year', days: 8 } },
    say: (v) => (v.how === 'unpaid' ? 'No' : `${v.how === 'part' ? `${n(v.part)}% is paid` : 'Yes'}${v.per === 'none' ? ', no limit' : `, ${days(v.days)} a ${String(v.per)}`}`) },
  { key: 'medical.certificate', section: 'Medical leave', question: 'When is a medical certificate needed?', timing: 'day', scopes: ALL,
    fields: [choice('how', 'Certificate', [['after', 'After some days'], ['always', 'Always'], ['never', 'Never']]), { key: 'days', label: 'For more than', type: 'number', min: 1, max: 90, unit: 'days in a row', when: { how: ['after'] } }],
    start: { how: 'after', days: 2 }, say: (v) => (v.how === 'after' ? `For more than ${days(v.days)} in a row` : v.how === 'always' ? 'Always' : 'Never') },
  { key: 'medical.longest', section: 'Medical leave', question: 'How long can one medical leave be?', timing: 'day', scopes: ALL,
    fields: [{ key: 'limited', label: 'There is a limit', type: 'yesno' }, { key: 'days', label: 'At most', type: 'number', min: 1, max: 365, unit: 'days in a row', when: { limited: [true] } }],
    start: { limited: false }, say: (v) => (v.limited ? `At most ${days(v.days)} in a row` : 'No limit') },
  pickOne('medical.year', 'Medical leave', 'For "days a year": which year?', [['calendar', 'The calendar year (January to December)'], ['financial', 'The financial year'], ['joining', 'A year from the joining date']], 'calendar',
    { scopes: ALL, help: 'The financial year starts in the month set under Company settings.' }),
  pickOne('medical.usesLeave', 'Medical leave', 'Does medical leave use up ordinary paid leave?', [['no', 'No'], ['yes', 'Yes'], ['after', 'Only once the medical leave days are used up']], 'no', { scopes: ALL }),
  yesNo('medical.approval', 'Medical leave', 'Does medical leave need approval by HR?', true, { help: 'A timekeeper can report it, but never approve it. If not, a report goes on the register at once, and HR is still told.' }),

  // ---- Payroll ----
  { key: 'payroll.rounding', section: 'Payroll', question: 'How is the final pay rounded?', timing: 'period', scopes: PLACES,
    fields: [choice('how', 'Rounding', [['nearest', 'To the nearest'], ['down', 'Always down'], ['none', 'Not rounded']]), choice('to', 'Steps of', [['1', '1'], ['5', '5'], ['10', '10']], { how: ['nearest', 'down'] })],
    start: { how: 'nearest', to: '1' }, say: (v) => (v.how === 'none' ? 'Not rounded' : `${v.how === 'down' ? 'Down' : 'To the nearest'} ${v.how === 'down' ? `to full ${String(v.to)}` : String(v.to)}`) },
  { key: 'payroll.advances', section: 'Payroll', question: 'How much of the pay may be taken to recover an advance?', timing: 'period', scopes: ALL,
    fields: [{ key: 'percent', label: 'At most', type: 'number', min: 0, max: 100, unit: '% of net pay' }], start: { percent: 50 }, say: (v) => `At most ${n(v.percent)}% of net pay` },
  pickOne('payroll.drafts', 'Payroll', 'A day is still a draft (not submitted): what does the payroll do?',
    [['wait', 'It waits until the day is submitted'], ['count', 'It counts the day as entered'], ['leave', 'It leaves the day out; it is paid later as an adjustment']], 'wait',
    { help: 'A day with nothing entered holds a labor payroll up. For staff, see Staff pay.' }),
  pickOne('payroll.steps', 'Payroll','Which steps does a payroll go through?', [['review', 'HR reviews it, then it is approved'], ['approve', 'It is approved at once']], 'review', { timing: 'period', scopes: COMPANY }),

  // ---- Daily cost (an estimate for management; never added to payroll) ----
  pickOne('cost.days', 'Daily cost', 'Which days does the daily cost estimate count?',
    [['payroll', 'What payroll would pay: present, paid leave, paid holidays, paid medical leave'], ['present', 'Only days at work (present or half day)']], 'payroll',
    { help: 'At the wage of the day, or the salary ÷ the staff divisor. The estimate is never added to payroll: finalized payroll is what was really paid.' }),
  pickOne('cost.overtime', 'Daily cost', 'Does overtime waiting for approval count in the daily cost estimate?',
    [['approved', 'No, approved overtime only'], ['waiting', 'Yes, waiting overtime counts too']], 'approved', { help: 'Refused overtime never counts.' }),

  // ---- Site transfers and rule changes ----
  pickOne('transfer.approval', 'Approvals', 'Does a site transfer need approval?', [['always', 'Yes, always'], ['project', 'Only to another project'], ['never', 'No, it counts at once']], 'always', { timing: 'now', scopes: COMPANY, help: 'Approving needs the right "Approve transfers" at both sites.' }),
  yesNo('rules.approval', 'Approvals', 'Does a change of these rules need approval?', false, { timing: 'now', scopes: COMPANY, everybody: true, help: 'Approving needs the right "Approve rule changes" at every site the rule counts for. A change that waits counts for nothing.' }),

  // ---- Approving your own work ----
  ...([['payroll', 'a payroll they prepared'], ['corrections', 'an attendance correction they asked for'], ['sheets', 'an attendance sheet they submitted'], ['overtime', 'overtime they entered'], ['leave', 'leave they asked for'], ['medical', 'medical leave they reported']] as const)
    .map(([k, what]) => yesNo(`own.${k}`, 'Own approval', `May someone approve ${what}?`, true, { timing: 'now', scopes: k === 'payroll' ? COMPANY : PLACES, help: LOG })),
  yesNo('own.transfer', 'Own approval', 'May someone approve a site transfer they asked for?', true, { timing: 'now', scopes: COMPANY, help: LOG }),
  yesNo('own.rules', 'Own approval', 'May someone approve a rule change they asked for?', true, { timing: 'now', scopes: COMPANY, everybody: true, help: `If nobody else has the right to approve it, they still may. ${LOG}` }),
];
function monthSay(v: RuleValue) { return Number(v.startDay) === 1 ? 'Every calendar month' : `Every month, from day ${n(v.startDay)}`; }

const RULE_BY_KEY = new Map(RULES.map((r) => [r.key, r]));
/** Payroll asks this for every person, day and rule: a lookup, not a search. */
export const ruleDef = (key: string) => RULE_BY_KEY.get(key);
export const RULE_SECTIONS = [...new Set(RULES.map((r) => r.section))];
/** The value while nobody has set one. */
export const startValue = (d: RuleDef, category: EmployeeCategory): RuleValue =>
  ('labor' in d.start && 'staff' in d.start ? (d.start as Record<EmployeeCategory, RuleValue>)[category] : d.start as RuleValue);
export const ruleCategories = (d: RuleDef): EmployeeCategory[] => (d.category ? [d.category] : ['labor', 'staff']);

/** Setting one value for everybody can take the place of two: what was before is then kept for labor and for staff. */
export type RuleBefore = RuleValue | Record<EmployeeCategory, RuleValue>;
export const sayBefore = (d: RuleDef, b: RuleBefore) =>
  ('labor' in b && 'staff' in b ? `Labor: ${d.say(b.labor as RuleValue)}. Staff: ${d.say(b.staff as RuleValue)}` : d.say(b as RuleValue));

/** Is this box asked, given the answers so far? */
export const asked = (f: RuleField, v: RuleValue) => Object.entries(f.when ?? {}).every(([k, is]) => is.includes(v[k] as string | boolean));

/** Checks an answer and drops what is not asked. `error` is in plain words. */
export function cleanRule(d: RuleDef, raw: Record<string, unknown>): { value: RuleValue; error?: undefined } | { value?: undefined; error: string } {
  const value: RuleValue = {};
  for (const f of d.fields) {
    if (!asked(f, value)) continue;
    const x = raw[f.key];
    const bad = (error: string) => ({ error: `${f.label}: ${error}` });
    if (f.type === 'yesno') {
      if (typeof x !== 'boolean') return bad('pick Yes or No.');
      value[f.key] = x;
    } else if (f.type === 'choice') {
      if (!f.options!.some((o) => o.value === x)) return bad('pick one from the list.');
      value[f.key] = x as string;
    } else if (f.type === 'number') {
      const num = typeof x === 'number' ? x : typeof x === 'string' && x.trim() ? Number(x) : NaN;
      if (!Number.isFinite(num)) return bad('enter a number.');
      if (num < f.min! || num > f.max!) return bad(`enter a number from ${f.min} to ${f.max!.toLocaleString('en')}.`);
      if (Number(num.toFixed(f.decimals ?? 0)) !== num) return bad(f.decimals ? `at most ${f.decimals} decimals.` : 'enter a whole number.');
      value[f.key] = num;
    } else if (f.type === 'time') {
      if (typeof x !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(x)) return bad('enter a time like 12:00.');
      value[f.key] = x;
    } else if (f.type === 'date') {
      if (typeof x !== 'string' || !isIsoDate(x)) return bad('pick a date.');
      value[f.key] = x;
    } else {
      const list = Array.isArray(x) ? x.map(Number) : typeof x === 'string' ? x.split(/[\s,;]+/).filter(Boolean).map(Number) : [NaN];
      const [low, high] = f.type === 'days' ? [0, 6] : [1, 28];
      if (list.some((y) => !Number.isInteger(y) || y < low || y > high)) return bad(f.type === 'days' ? 'pick days of the week.' : 'enter days from 1 to 28, like 1, 11, 21.');
      const sorted = [...new Set(list)].sort((a, b) => a - b);
      if (f.type === 'monthDays' && !sorted.length) return bad('enter at least one day, like 1, 11, 21.');
      if (f.type === 'days' && sorted.length === 7) return bad('at least one working day must be left.');
      value[f.key] = sorted;
    }
  }
  return { value };
}

// ---- Which rule counts ----

/** A dated value. `category` null = everybody; at most one of the three ids is set, none = the whole company. */
export interface DatedRule {
  id: string; key: string; category: EmployeeCategory | null; projectId: string | null; siteId: string | null; employeeId: string | null;
  value: RuleValue; from: string; to: string | null;
}
export interface RuleWho { category: EmployeeCategory; siteId?: string | null; projectId?: string | null; employeeId?: string | null }
export const scopeOf = (r: Pick<DatedRule, 'projectId' | 'siteId' | 'employeeId'>): RuleScope => (r.employeeId ? 'employee' : r.siteId ? 'site' : r.projectId ? 'project' : 'company');

/** 7 = strongest. 0 = not for this person. */
function strength(r: DatedRule, w: RuleWho): number {
  if (r.category && r.category !== w.category) return 0;
  const own = r.category ? 1 : 0;
  if (r.employeeId) return r.employeeId === w.employeeId ? 7 : 0;
  if (r.siteId) return r.siteId === w.siteId ? 5 + own : 0;
  if (r.projectId) return r.projectId === w.projectId ? 3 + own : 0;
  return 1 + own;
}

export interface RuleAnswer { value: RuleValue; /** null = the starting value. */ rule: DatedRule | null }

/** The value of a rule for somebody on a date, and where it comes from. Give only rules in force (status "active"). */
export function ruleFor(rows: DatedRule[], key: string, who: RuleWho, date: string): RuleAnswer {
  const d = ruleDef(key);
  if (!d) throw new Error(`Unknown rule "${key}".`);
  let best: DatedRule | null = null, top = 0;
  for (const r of rows) {
    if (r.key !== key || r.from > date || (r.to && r.to < date)) continue;
    const s = strength(r, who);
    if (s > top) { top = s; best = r; }
  }
  return { value: best ? best.value : startValue(d, who.category), rule: best };
}

/** Every rule that fits somebody on a date, the strongest first: the one that counts, then those it stands above. */
export const rulesFor = (rows: DatedRule[], key: string, who: RuleWho, date: string) =>
  rows.filter((r) => r.key === key && r.from <= date && (!r.to || r.to >= date) && strength(r, who) > 0).sort((a, b) => strength(b, who) - strength(a, who));

/** Where somebody worked and when, without end = until further notice. */
export interface Stay { siteId: string; projectId: string | null; from: string; to: string | null }
const stayOn = (stays: Stay[], date: string) => stays.find((s) => s.from <= date && (!s.to || s.to >= date));

/**
 * The day on which a rule is read for somebody's work on `date`, and where they were then. A rule for a pay period is read on the first
 * day of that period, or on their first day of work in it. null = they did not work here on `date`. PAYROLL ASKS HERE TOO.
 */
export function readingDay(rows: DatedRule[], d: RuleDef, person: { category: EmployeeCategory; employeeId: string; stays: Stay[] }, date: string): { on: string; who: RuleWho & { siteId: string } } | null {
  if (!stayOn(person.stays, date)) return null;
  let on = date;
  if (d.timing === 'period') {
    const { from } = payPeriod(ruleFor(rows, `${person.category}.schedule`, { category: person.category }, date).value, date);
    on = stayOn(person.stays, from) ? from : person.stays.map((s) => s.from).filter((x) => x > from && x <= date).sort()[0]!;
  }
  const at = stayOn(person.stays, on)!;
  return { on, who: { category: person.category, employeeId: person.employeeId, siteId: at.siteId, projectId: at.projectId } };
}

// ---- Rules that contradict each other ----

interface Clash { keys: string[]; category?: EmployeeCategory; check: (get: (key: string) => RuleValue) => string | null }
const CLASHES: Clash[] = [
  { keys: ['hours.standard', 'overtime.paid', 'overtime.most'], check: (g) => {
    const total = Number(g('hours.standard').hours) + (g('overtime.most').limited ? Number(g('overtime.most').hours) : 0);
    return g('overtime.paid').yes && total > 24 ? `a full day and the most overtime together make ${total} hours, more than a day has` : null;
  } },
  { keys: ['labor.holidayWork', 'overtime.paid'], category: 'labor', check: (g) => (g('labor.holidayWork').how === 'overtime' && !g('overtime.paid').yes ? 'work on a holiday counts as overtime, but overtime is not paid, so that work would be worth nothing' : null) },
  { keys: ['leave.monthly', 'leave.extra'], check: (g) => (g('leave.extra').how === 'next' && g('leave.monthly').days === 0 ? "extra leave is taken from next month's leave, but there is no paid leave" : null) },
  { keys: ['medical.usesLeave', 'medical.pay'], check: (g) => {
    const p = g('medical.pay');
    return g('medical.usesLeave').how === 'after' && (p.how === 'unpaid' || p.per === 'none') ? 'ordinary leave is used once the medical leave days are used up, but medical leave has no number of days' : null;
  } },
];

/** What the rules say against each other for somebody on a date; `about` = only clashes this rule takes part in. */
export function ruleClashes(rows: DatedRule[], who: RuleWho, date: string, about: string): string[] {
  return CLASHES.filter((c) => c.keys.includes(about) && (!c.category || c.category === who.category))
    .flatMap((c) => c.check((k) => ruleFor(rows, k, who, date).value) ?? []);
}
/** The rules that can contradict this one. */
export const clashKeys = (key: string) => [...new Set(CLASHES.filter((c) => c.keys.includes(key)).flatMap((c) => c.keys))];

// ---- Pay periods ----

const monthDay = (iso: string, day: number) => `${iso.slice(0, 7)}-${String(day).padStart(2, '0')}`;

/** The pay period a day belongs to, from the value of labor.schedule or staff.schedule. Periods never overlap and leave no gap. */
export function payPeriod(schedule: RuleValue, date: string): { from: string; to: string } {
  if (schedule.how === 'weekly' || schedule.how === 'twoweeks') {
    const length = schedule.how === 'weekly' ? 7 : 14;
    // 4 January 1970 was a Sunday.
    const first = schedule.how === 'weekly' ? addDays('1970-01-04', Number(schedule.weekday)) : String(schedule.anchor);
    const since = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000);
    const from = addDays(date, -(((since % length) + length) % length));
    return { from, to: addDays(from, length - 1) };
  }
  const starts = schedule.how === 'halves' ? [1, Number(schedule.firstEnds) + 1] : schedule.how === 'own' ? schedule.days as number[] : [Number(schedule.startDay)];
  const lastMonth = addDays(monthDay(date, 1), -1), nextMonth = addDays(monthDay(date, 28), 4);
  const all = [lastMonth, date, nextMonth].flatMap((m) => starts.map((d) => monthDay(m, d)));
  const at = all.filter((d) => d <= date).length;
  return { from: all[at - 1]!, to: addDays(all[at]!, -1) };
}
