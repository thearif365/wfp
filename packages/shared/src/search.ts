/**
 * Universal search (the box at the top of every page, like QuickBooks Online).
 * One query is read three ways, so each search provider can match what fits it:
 *   text   - always (names, codes, references, document numbers, phone, ...)
 *   amount - when the query looks like money: "1250", "1,250.50", "Rs 1250", "$99"
 *   date   - when the query looks like a date: "2026-12-10", "10/12/2026" (day first), "10-12-2026"
 */
export interface ParsedSearch {
  text: string;
  amount?: number;
  /** ISO date YYYY-MM-DD */
  date?: string;
}

export function parseSearch(raw: string): ParsedSearch {
  const text = raw.trim().replace(/\s+/g, ' ');
  const out: ParsedSearch = { text };

  const money = text.replace(/^(rs\.?|pkr|\$|usd)\s*/i, '').replace(/,/g, '');
  if (/^-?\d+(\.\d{1,4})?$/.test(money)) out.amount = Math.abs(Number(money));

  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) out.date = iso(+m[1], +m[2], +m[3]);
  m = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) out.date = iso(+m[3], +m[2], +m[1]);
  if (out.date === '') delete out.date;
  return out;
}

function iso(y: number, mo: number, d: number): string {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** One search result. `link` is an app path; `?open=<id>` opens the record's edit form. */
export interface SearchHit {
  type: string;        // e.g. "company", "site", "user", later "employee", "payroll"
  typeLabel: string;   // e.g. "Company"
  icon: string;        // lucide icon name
  id: string;
  title: string;
  subtitle?: string;
  amount?: number;
  date?: string;
  link: string;
}
