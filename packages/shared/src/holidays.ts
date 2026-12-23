import { addDays } from './dates';
import { ruleFor, type DatedRule, type RuleWho } from './rules';

/** What a public holiday is for labor or for staff. `rule` = the pay rules decide; `none` = a working day for them. */
export const HOLIDAY_PAY = [
  { value: 'rule', label: 'As the pay rules say' }, { value: 'paid', label: 'Paid' }, { value: 'unpaid', label: 'Unpaid' }, { value: 'none', label: 'A working day' },
] as const;
export type HolidayPay = (typeof HOLIDAY_PAY)[number]['value'];

/** One public holiday, one or more days. At most one of the two ids is set, none = the whole company. */
export interface Holiday { id: string; name: string; nameUr: string | null; from: string; to: string; projectId: string | null; siteId: string | null; labor: HolidayPay; staff: HolidayPay; expected: boolean }

/** The public holiday somebody has on a date, or null. The closest one counts: the site's, then the project's, then the company's; "a working day" there cancels a wider one. */
export function holidayOn<T extends Omit<Holiday, 'name' | 'nameUr' | 'expected'>>(list: T[], who: RuleWho, date: string): T | null {
  let best: T | null = null, top = 0;
  for (const h of list) {
    if (date < h.from || date > h.to) continue;
    const s = h.siteId ? (h.siteId === who.siteId ? 3 : 0) : h.projectId ? (h.projectId === who.projectId ? 2 : 0) : 1;
    if (s > top) { top = s; best = h; }
  }
  return best && best[who.category] !== 'none' ? best : null;
}

export type DayKind = { kind: 'work' } | {
  kind: 'weekly' | 'public'; holiday: string | null;
  /** around = only for someone present on the working day before and after. */
  paid: boolean | 'around';
};

/** Is this date a working day for somebody, the weekly holiday or a public one, and is it paid? Attendance and payroll both ask here. */
/** Every rule dayKind reads. Payroll gives it only these, as it asks for every person and day: add a key here when dayKind reads one more. */
export const DAY_KIND_KEYS = ['week.holidays', 'week.both', 'labor.publicHoliday', 'staff.holidays', 'labor.weeklyHoliday'];
export function dayKind(rules: DatedRule[], holidays: Holiday[], who: RuleWho, date: string): DayKind {
  const rule = (key: string) => ruleFor(rules, key, who, date).value;
  const weekly = (rule('week.holidays').days as number[]).includes(new Date(`${date}T00:00:00Z`).getUTCDay());
  const h = holidayOn(holidays, who, date);
  if (h && !(weekly && rule('week.both').how === 'weekly')) {
    const own = h[who.category];
    const paid = own === 'rule' ? (who.category === 'labor' ? rule('labor.publicHoliday').yes : rule('staff.holidays').public) === true : own === 'paid';
    return { kind: 'public', holiday: h.name, paid };
  }
  if (!weekly) return { kind: 'work' };
  if (who.category === 'staff') return { kind: 'weekly', holiday: null, paid: rule('staff.holidays').weekly === true };
  const how = rule('labor.weeklyHoliday').how;
  return { kind: 'weekly', holiday: null, paid: how === 'around' ? 'around' : how === 'paid' };
}

// ---- Suggestions for a year: only offered to pick from, never added by themselves ----

export interface HolidaySuggestion { name: string; nameUr: string; from: string; to: string; expected: boolean; /** Name of a longer holiday this one falls into: adding both would give one day two holidays. */ within: string | null }
const FIXED: [string, string, string][] = [
  ['02-05', 'Kashmir Day', 'یوم یکجہتی کشمیر'], ['03-23', 'Pakistan Day', 'یوم پاکستان'], ['05-01', 'Labour Day', 'یوم مزدور'], ['05-28', 'Youm-e-Takbeer', 'یوم تکبیر'],
  ['08-14', 'Independence Day', 'یوم آزادی'], ['11-09', 'Iqbal Day', 'یوم اقبال'], ['12-25', 'Quaid-e-Azam Day', 'یوم قائد اعظم'],
];
/** Islamic month, day, length in days. */
const BY_MOON: [number, number, number, string, string][] = [
  [1, 9, 2, 'Ashura', 'عاشورہ'], [3, 12, 1, 'Eid Milad-un-Nabi', 'عید میلاد النبی'], [10, 1, 3, 'Eid-ul-Fitr', 'عید الفطر'], [12, 10, 3, 'Eid-ul-Adha', 'عید الاضحیٰ'],
];

/**
 * Pakistan's usual public holidays in a year. The ones that follow the moon are worked out from the Umm al-Qura calendar plus one day, as the
 * moon is usually seen a day later in Pakistan; they are marked `expected` until HR confirms the date.
 */
export function holidaySuggestions(year: number): HolidaySuggestion[] {
  const out: HolidaySuggestion[] = FIXED.map(([d, name, nameUr]) => ({ name, nameUr, from: `${year}-${d}`, to: `${year}-${d}`, expected: false, within: null }));
  const islamic = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { timeZone: 'UTC', day: 'numeric', month: 'numeric' });
  for (let saudi = `${year - 1}-12-31`; saudi <= `${year}-12-30`; saudi = addDays(saudi, 1)) {
    const parts = islamic.formatToParts(new Date(`${saudi}T00:00:00Z`));
    const num = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const hit = BY_MOON.find(([month, day]) => month === num('month') && day === num('day'));
    if (hit) { const from = addDays(saudi, 1); out.push({ name: hit[3], nameUr: hit[4], from, to: addDays(from, hit[2] - 1), expected: true, within: null }); }
  }
  for (const h of out) if (!h.expected) h.within = out.find((m) => m.expected && h.from >= m.from && h.from <= m.to)?.name ?? null;
  return out.sort((a, b) => (a.from < b.from ? -1 : 1));
}
