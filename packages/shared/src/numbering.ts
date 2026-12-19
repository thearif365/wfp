/**
 * Number series: how documents are numbered. Numbers run per series, per site, per financial year
 * (table `number_sequences`). The prefix and format are stored per company in `doc_series` (data), seeded from these.
 * Format tokens: {PREFIX} {SITE} {YYYY} {YY} {SEQ} ({SEQ} is zero-padded to `padding`).
 * Employee numbers do not use this: they follow the person across sites (settings employeePrefix…, employees.service.ts).
 */
export const DOC_SERIES = [
  { code: 'TR', name: 'Site Transfer', icon: 'ArrowRightLeft' },
  { code: 'LP', name: 'Labor Payroll', icon: 'Wallet' },
  { code: 'SP', name: 'Staff Payroll', icon: 'Banknote' },
  { code: 'WS', name: 'Wage Slip', icon: 'FileText' },
  { code: 'PS', name: 'Payslip', icon: 'FileText' },
  { code: 'AD', name: 'Advance', icon: 'HandCoins' },
] as const;

export type DocSeriesCode = (typeof DOC_SERIES)[number]['code'];
export const docSeriesDef = (code: string) => DOC_SERIES.find((v) => v.code === code);
export const DEFAULT_NUMBER_FORMAT = '{PREFIX}-{SITE}-{YY}-{SEQ}';
export const DEFAULT_NUMBER_PADDING = 5;

/** Builds a document number, e.g. formatDocNumber('{PREFIX}-{SITE}-{YY}-{SEQ}', 'LP', 'HO', 2026, 7, 5) = "LP-HO-26-00007". */
export function formatDocNumber(format: string, prefix: string, siteCode: string, year: number, seq: number, padding: number): string {
  return format
    .replace('{PREFIX}', prefix)
    .replace('{SITE}', siteCode)
    .replace('{YYYY}', String(year))
    .replace('{YY}', String(year).slice(-2))
    .replace('{SEQ}', String(seq).padStart(padding, '0'));
}

/** The financial year a date belongs to, named by the year it STARTS in (July 2026 to June 2027 = 2026). */
export function fiscalYearOf(isoDate: string, startMonth: number): number {
  const [y, m] = isoDate.split('-').map(Number);
  return m >= startMonth ? y : y - 1;
}
