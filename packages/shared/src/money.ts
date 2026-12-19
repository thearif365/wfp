/**
 * Money and quantity helpers. The database stores Decimal(19,4). For sums in JavaScript we work in
 * integer "cents" (1/100) so 0.1 + 0.2 problems never reach the books.
 */
export const toCents = (v: number | string): number => Math.round(Number(v) * 100);
export const fromCents = (c: number): number => c / 100;

/** Adds money values safely. sumMoney(['10.10', 20.2]) = 30.3 */
export const sumMoney = (values: (number | string)[]): number => fromCents(values.reduce<number>((a, v) => a + toCents(v), 0));

/** Formats a number for display: formatMoney(1234.5) = "1,234.50" */
export const formatMoney = (v: number | string, decimals = 2): string =>
  Number(v).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
