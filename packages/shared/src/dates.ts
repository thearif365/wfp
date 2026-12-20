/** Date helpers. Business dates are plain "YYYY-MM-DD" strings in the company's own time zone. */

/** Today (or the day of `at`) in a time zone, e.g. todayIn('Asia/Karachi') = "2026-12-10". */
export function todayIn(timeZone: string, at: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  } catch {
    return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  }
}

/** The clock in a time zone, to compare as text: nowIn('Asia/Karachi') = "2026-12-10T14:05". */
export function nowIn(timeZone: string, at: Date = new Date()): string {
  const time = (tz?: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
  let clock: string;
  try { clock = time(timeZone); } catch { clock = time(); }
  return `${todayIn(timeZone, at)}T${clock}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Shows an ISO date in the company's format: formatDate('2026-12-10', 'DD/MM/YYYY') = "10/12/2026". */
export function formatDate(iso: string | null | undefined, format = 'DD/MM/YYYY'): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  if (!y || !m || !d) return iso;
  return format
    .replace('YYYY', y)
    .replace('MMM', MONTHS[Number(m) - 1] ?? m)
    .replace('MM', m)
    .replace('DD', d);
}

/** A real calendar day: JavaScript alone reads 31 February as 3 March. */
export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * A date as people type it, read in the company's format: "1/7/2026", "01-07-26", "1 Jul 2026" or "2026-07-01". Null when it is no real day.
 * Only a format that starts with the month reads 1/7 as 7 January.
 */
export function readDate(typed: string, format = 'DD/MM/YYYY'): string | null {
  const s = typed.trim().replace(/[ T]+\d{1,2}:\d{2}(:\d{2})?.*$/, '');
  const build = (y: string, m: number, d: string) => {
    const year = y.length === 2 ? (Number(y) < 80 ? 2000 : 1900) + Number(y) : Number(y);
    const iso = `${year}-${String(m).padStart(2, '0')}-${d.padStart(2, '0')}`;
    return isIsoDate(iso) ? iso : null;
  };
  let p = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (p) return build(p[1]!, Number(p[2]), p[3]!);
  p = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/.exec(s);
  if (p) return format.startsWith('MM') ? build(p[3]!, Number(p[1]), p[2]!) : build(p[3]!, Number(p[2]), p[1]!);
  p = /^(\d{1,2})[-/. ]*([A-Za-z]{3,9})[-/., ]*(\d{4}|\d{2})$/.exec(s);
  if (p) return build(p[3]!, MONTHS.findIndex((m) => p![2]!.toLowerCase().startsWith(m.toLowerCase())) + 1, p[1]!);
  return null;
}

/** First day of the month of an ISO date. */
export const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;

/** An ISO date moved by whole days: addDays('2026-12-01', -1) = "2026-11-30". */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (both ISO dates). */
export const daysFrom = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

export interface DatePreset { key: string; label: string; from: string; to: string }

/**
 * Quick periods for reports, from the company's today and financial year start month (weeks start on Monday).
 * For a one-date report use each preset's `to` (e.g. "Last month" = the last day of last month).
 */
export function datePresets(today: string, fyStartMonth = 1): DatePreset[] {
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const weekStart = addDays(today, -dow);
  const lastMonthEnd = addDays(monthStart(today), -1);
  const y = Number(today.slice(0, 4));
  const start = Math.min(12, Math.max(1, Math.round(fyStartMonth) || 1));
  const fyYear = Number(today.slice(5, 7)) >= start ? y : y - 1;
  const fyStart = `${fyYear}-${String(start).padStart(2, '0')}-01`;
  const yesterday = addDays(today, -1);
  return [
    { key: 'today', label: 'Today', from: today, to: today },
    { key: 'yesterday', label: 'Yesterday', from: yesterday, to: yesterday },
    { key: 'week', label: 'This week', from: weekStart, to: today },
    { key: 'last-week', label: 'Last week', from: addDays(weekStart, -7), to: addDays(weekStart, -1) },
    { key: 'month', label: 'This month', from: monthStart(today), to: today },
    { key: 'last-month', label: 'Last month', from: monthStart(lastMonthEnd), to: lastMonthEnd },
    { key: 'year', label: 'This financial year', from: fyStart, to: today },
    { key: 'last-year', label: 'Last financial year', from: `${fyYear - 1}-${String(start).padStart(2, '0')}-01`, to: addDays(fyStart, -1) },
  ];
}
