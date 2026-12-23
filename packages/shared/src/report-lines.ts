import type { EmployeeCategory } from './employees';

/**
 * Reports made of lines (Phase 9, docs/REQUIREMENTS.md section 15). Each filters by dates, project, site, category and one person.
 * From attendance: absent employees and the overtime register (hours and whether they were approved).
 * From finalized payroll (pay periods that end in the dates; reversed payrolls left out): overtime payments, deductions, advance recoveries.
 */
export const LINES_MAX_DAYS = 366;
export const ATTENDANCE_LINE_KINDS = ['absent', 'overtime'] as const;
export type AttendanceLineKind = (typeof ATTENDANCE_LINE_KINDS)[number];
export const PAY_REPORT_KINDS = ['overtime', 'deductions', 'advances'] as const;
export type PayReportKind = (typeof PAY_REPORT_KINDS)[number];

interface Place { site: { id: string; code: string; name: string }; project: { id: string; code: string; name: string } | null }
export interface AttendanceLine extends Place {
  date: string; category: EmployeeCategory;
  employee: { id: string; number: string; name: string; designation: string };
  status: { code: string; name: string };
  hours: number; overtime: number;
  /** none | pending | approved | refused */
  overtimeStatus: string; decidedBy: string | null; note: string | null; remarks: string | null;
  /** The sheet: draft | submitted | frozen … */
  sheet: string;
}
export interface AttendanceLines { kind: AttendanceLineKind; from: string; to: string; rows: AttendanceLine[] }

export interface PayReportLine extends Place {
  run: { id: string; number: string; category: EmployeeCategory; status: string };
  from: string; to: string;
  employee: { id: string; number: string; name: string };
  label: string; quantity: number | null; rate: number | null; amount: number;
}
export interface PayReportLines { kind: PayReportKind; from: string; to: string; rows: PayReportLine[] }
