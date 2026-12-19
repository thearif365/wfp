import { addDays } from './dates';

/** Labor is paid a daily wage, staff a monthly salary. A person keeps one category per record. */
export const EMPLOYEE_CATEGORIES = ['labor', 'staff'] as const;
export type EmployeeCategory = (typeof EMPLOYEE_CATEGORIES)[number];
export const isEmployeeCategory = (s: string): s is EmployeeCategory => (EMPLOYEE_CATEGORIES as readonly string[]).includes(s);
export const CATEGORY_LABELS: Record<EmployeeCategory, string> = { labor: 'Labor', staff: 'Staff' };
export const PAY_LABELS: Record<EmployeeCategory, string> = { labor: 'Daily wage', staff: 'Monthly salary' };

/** Worked out from the dates, never stored: upcoming (joins later), working, left (after the last day). */
export const EMPLOYEE_STATUSES = ['working', 'upcoming', 'left'] as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];
export function employeeStatus(joiningDate: string, leavingDate: string | null, today: string): EmployeeStatus {
  if (leavingDate && leavingDate < today) return 'left';
  return joiningDate > today ? 'upcoming' : 'working';
}

/** "35202-1234567-1", with spaces or without dashes → the 13 digits; null when it is not a CNIC number. */
export function cnicDigits(s: string): string | null {
  const d = s.replace(/[\s-]/g, '');
  return /^[1-9]\d{12}$/.test(d) ? d : null;
}
export const formatCnic = (digits: string | null | undefined) => (digits ? digits.replace(/^(\d{5})(\d{7})(\d)$/, '$1-$2-$3') : '');
/** While typing: keeps the digits and puts the dashes in. */
export function typeCnic(s: string) {
  const d = s.replace(/\D/g, '').slice(0, 13);
  return [d.slice(0, 5), d.slice(5, 12), d.slice(12)].filter(Boolean).join('-');
}

/** The number an employee gets, e.g. employeeNumber('L', 7, 4) = "L-0007". */
export const employeeNumber = (prefix: string, seq: number, digits: number) => `${prefix ? `${prefix}-` : ''}${String(seq).padStart(digits, '0')}`;

/** Largest document, and largest photo after the browser has made it small. */
export const DOCUMENT_MAX_MB = 10;
export const PHOTO_MAX_KB = 500;
/** A document with a "Valid until" date: that day still counts. Null = fine, or no date. */
export function documentWarning(validUntil: string | null, today: string, warnDays: number): 'expired' | 'soon' | null {
  if (!validUntil) return null;
  if (validUntil < today) return 'expired';
  return warnDays > 0 && validUntil <= addDays(today, warnDays) ? 'soon' : null;
}
