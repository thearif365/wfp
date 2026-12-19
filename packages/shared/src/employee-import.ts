import type { EmployeeCategory } from './employees';

/** Adding many people from an Excel sheet. The browser reads the file into cells; this turns cells into rows; the server checks them. */
export const IMPORT_MAX_ROWS = 1000;

export const IMPORT_KEYS = [
  'name', 'fatherName', 'cnic', 'phone', 'address', 'designation', 'department', 'site', 'joiningDate', 'number', 'pay', 'paymentMethod', 'bankName', 'accountTitle', 'accountNumber', 'notes',
] as const;
export type ImportKey = (typeof IMPORT_KEYS)[number];
/** One person as typed in the sheet. `row` is the row number in Excel. */
export type ImportRow = { row: number } & Partial<Record<ImportKey, string>>;
export type SheetCell = string | number | null | undefined;

/** Heading in our own sheet, and other headings that mean the same (letters only, small). */
const COLUMNS: Record<ImportKey, { label: string; also: string[] }> = {
  name: { label: 'Full name', also: ['name', 'employeename', 'workername'] },
  fatherName: { label: "Father's name", also: ['fathername', 'father'] },
  cnic: { label: 'CNIC', also: ['cnicnumber', 'cnicno', 'nic', 'idcard', 'idcardnumber'] },
  phone: { label: 'Mobile', also: ['mobilenumber', 'mobileno', 'phone', 'phonenumber', 'contact', 'contactnumber', 'cell'] },
  address: { label: 'Address', also: [] },
  designation: { label: 'Designation', also: ['jobcategory', 'trade', 'job'] },
  department: { label: 'Department', also: [] },
  site: { label: 'Site', also: ['sitename', 'sitecode', 'worksite'] },
  joiningDate: { label: 'Joining date', also: ['joined', 'dateofjoining', 'doj'] },
  number: { label: 'Employee number', also: ['number', 'employeeno', 'empno', 'employeeid'] },
  pay: { label: '', also: ['wage', 'salary', 'pay', 'rate', 'dailyrate', 'basicsalary', 'monthlybasicsalary'] },
  paymentMethod: { label: 'Paid by', also: ['paymentmethod'] },
  bankName: { label: 'Bank or wallet', also: ['bank', 'bankname'] },
  accountTitle: { label: 'Account title', also: [] },
  accountNumber: { label: 'Account number', also: ['accountno', 'iban', 'accountnumberoriban'] },
  notes: { label: 'Notes', also: ['remarks'] },
};
const PAY_HEADING: Record<EmployeeCategory, string> = { labor: 'Daily wage', staff: 'Monthly salary' };
export const importLabel = (key: ImportKey, category: EmployeeCategory) => (key === 'pay' ? PAY_HEADING[category] : COLUMNS[key].label);
/** The column a problem list is written in, so a corrected file can be picked again. */
export const PROBLEM_HEADING = 'Problem';

const letters = (s: string) => s.replace(/\(.*?\)/g, '').toLowerCase().replace(/[^a-z]/g, '');
const KEY_OF = new Map<string, ImportKey>(IMPORT_KEYS.flatMap((k) => [...(k === 'pay' ? Object.values(PAY_HEADING) : [COLUMNS[k].label]).map(letters), ...COLUMNS[k].also].map((h) => [h, k] as const)));

/** An Excel day number as an ISO date (day 60 is the 29 February 1900 that Excel made up; nobody here is that old). */
export function excelDay(n: number, from1904 = false): string {
  return new Date(Date.UTC(1899, 11, 30 + Math.floor(n) + (from1904 ? 1462 : 0))).toISOString().slice(0, 10);
}

function cellText(v: SheetCell, key: ImportKey, from1904: boolean): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (key === 'joiningDate') return v >= 1 && v < 200000 ? excelDay(v, from1904) : String(v);
  // Excel keeps 15 digits of a number. A longer one (an account number) has already lost its end: the server says so.
  return Math.abs(v) >= 1e15 ? v.toExponential() : String(v);
}

export interface SheetRead { rows: ImportRow[]; unused: string[]; headingRow: number }

/** Finds the heading row and reads the people under it. Throws with what to do when it is not such a sheet. */
export function readPeopleSheet(cells: SheetCell[][], category: EmployeeCategory, from1904 = false): SheetRead {
  const keysOf = (r: SheetCell[] | undefined) => Array.from(r ?? [], (c) => (typeof c === 'string' ? KEY_OF.get(letters(c)) : undefined));
  const at = cells.slice(0, 20).findIndex((r) => { const k = keysOf(r); return k.includes('name') && k.filter(Boolean).length >= 2; });
  if (at < 0) throw new Error('No headings found. The sheet needs a row with Full name, Designation, Joining date and so on. Use our empty sheet.');
  const heads = Array.from(cells[at]!, (c) => String(c ?? '').trim());
  const keys = keysOf(cells[at]);
  const other = PAY_HEADING[category === 'labor' ? 'staff' : 'labor'];
  if (heads.some((h) => letters(h) === letters(other))) throw new Error(`This sheet has "${other}", so it is for ${category === 'labor' ? 'staff' : 'labor'}. Pick it on the other page.`);
  const twice = keys.find((k, i) => k && keys.indexOf(k) !== i);
  if (twice) throw new Error(`Two columns mean "${importLabel(twice, category)}". Keep one of them.`);
  const rows: ImportRow[] = [];
  for (let r = at + 1; r < cells.length; r++) {
    const row: ImportRow = { row: r + 1 };
    keys.forEach((k, c) => { const v = k && cellText(cells[r]?.[c], k, from1904); if (k && v) row[k] = v; });
    if (Object.keys(row).length > 1) rows.push(row);
  }
  if (!rows.length) throw new Error('There is nobody under the headings.');
  if (rows.length > IMPORT_MAX_ROWS) throw new Error(`The sheet has ${rows.length} people. Split it into files of ${IMPORT_MAX_ROWS} at most.`);
  return { rows, unused: heads.filter((h, i) => h && !keys[i] && h !== PROBLEM_HEADING), headingRow: at + 1 };
}
