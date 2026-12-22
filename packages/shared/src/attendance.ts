import { addDays } from './dates';
import type { EmployeeCategory } from './employees';
import type { DayKind } from './holidays';
import type { RuleValue } from './rules';

/**
 * What an attendance status means. Companies name their own statuses (table `attendance_statuses`), but each one has exactly one of
 * these meanings, and only the meaning and the HR rules decide about pay. Never ask for a status by its name or mark.
 */
export const STATUS_MEANINGS = [
  { value: 'present', label: 'Present', about: 'A full day of work.' },
  { value: 'half', label: 'Half day', about: 'Part of a day. The rule on half days says how much is paid.' },
  { value: 'absent', label: 'Absent', about: 'Not at work, without leave. Not paid.' },
  { value: 'paid_leave', label: 'Paid leave', about: 'Uses up the paid leave of the month. The leave rules say what happens above it.' },
  { value: 'unpaid_leave', label: 'Unpaid leave', about: 'Away with permission. Not paid.' },
  { value: 'medical', label: 'Medical leave', about: 'Ill. The medical leave rules say whether it is paid.' },
  { value: 'holiday', label: 'Holiday', about: 'A weekly or public holiday. The holiday rules say whether it is paid.' },
] as const;
export type StatusMeaning = (typeof STATUS_MEANINGS)[number]['value'];
export const meaningOf = (value: string) => STATUS_MEANINGS.find((m) => m.value === value);

export const STATUS_FOR = [{ value: 'both', label: 'Labor and staff' }, { value: 'labor', label: 'Labor' }, { value: 'staff', label: 'Staff' }] as const;
export type StatusFor = (typeof STATUS_FOR)[number]['value'];

export interface AttendanceStatus { id: string; code: string; name: string; nameUr: string | null; meaning: StatusMeaning; category: StatusFor; isActive: boolean; sort: number }

/** Copied into a new company once; HR changes them on the screen. */
export const DEFAULT_STATUSES: Pick<AttendanceStatus, 'code' | 'name' | 'nameUr' | 'meaning'>[] = [
  { code: 'P', name: 'Present', nameUr: 'حاضر', meaning: 'present' },
  { code: 'HD', name: 'Half day', nameUr: 'آدھا دن', meaning: 'half' },
  { code: 'A', name: 'Absent', nameUr: 'غیر حاضر', meaning: 'absent' },
  { code: 'PL', name: 'Paid leave', nameUr: 'تنخواہ کے ساتھ چھٹی', meaning: 'paid_leave' },
  { code: 'UL', name: 'Unpaid leave', nameUr: 'بغیر تنخواہ چھٹی', meaning: 'unpaid_leave' },
  { code: 'ML', name: 'Medical leave', nameUr: 'بیماری کی چھٹی', meaning: 'medical' },
  { code: 'H', name: 'Holiday', nameUr: 'تعطیل', meaning: 'holiday' },
];

/** The meanings that would have no status left, for labor or for staff: without one, such a day could not be entered. */
export function missingMeanings(list: Pick<AttendanceStatus, 'meaning' | 'category' | 'isActive'>[]) {
  const out: { label: string; category: EmployeeCategory }[] = [];
  for (const m of STATUS_MEANINGS) for (const category of ['labor', 'staff'] as const) {
    if (!list.some((s) => s.isActive && s.meaning === m.value && (s.category === 'both' || s.category === category))) out.push({ label: m.label, category });
  }
  return out;
}

// ---- The daily register: one sheet per site, date, and labor or staff ----

/** new = nothing entered yet. frozen = submitted and locked by the rule; only HR can open it again. */
export type SheetState = 'new' | 'draft' | 'submitted' | 'frozen';
export type SheetApproval = 'none' | 'waiting' | 'approved';
export type OvertimeStatus = 'none' | 'pending' | 'approved' | 'refused';

/** Was somebody at work on such a day? Only then are there hours and overtime. */
export const atWork = (meaning: StatusMeaning) => meaning === 'present' || meaning === 'half';

/** What the rules allow one person on one date. */
export interface EntryLimits {
  /** Hours of a full day. */
  standard: number;
  half: boolean;
  /** The most overtime: 0 = overtime is not paid, 24 = no limit. */
  overtime: number;
}

/** The hours a status stands for while nobody typed other ones. */
export const usualHours = (meaning: StatusMeaning, standard: number) =>
  (meaning === 'present' ? standard : meaning === 'half' ? Math.round(standard * 50) / 100 : 0);

export type EntryProblem = 'noHalf' | 'notAtWork' | 'noHours' | 'tooManyHours' | 'noOvertime' | 'tooMuchOvertime' | 'longDay';
/** What is wrong with an entry, or null. The screen says it in its own language, the server in English. */
export function entryProblem(meaning: StatusMeaning, hours: number, overtime: number, l: EntryLimits): EntryProblem | null {
  if (!atWork(meaning)) return hours || overtime ? 'notAtWork' : null;
  if (meaning === 'half' && !l.half) return 'noHalf';
  if (!(hours > 0)) return 'noHours';
  if (hours > l.standard) return 'tooManyHours';
  if (overtime > 0 && l.overtime === 0) return 'noOvertime';
  if (overtime > l.overtime) return 'tooMuchOvertime';
  return hours + overtime > 24 ? 'longDay' : null;
}

/** The last minute to submit a date on time ("2026-12-11T12:00"), from the value of attendance.deadline. Compare with nowIn(). */
export const sheetDeadline = (rule: RuleValue, date: string) => `${addDays(date, Number(rule.days))}T${String(rule.time)}`;

/** When a sheet locks, from the value of attendance.lock. `approvedAt` null = nobody has approved it. */
export function lockTime(rule: RuleValue, submittedAt: Date, approvedAt: Date | null): Date | null {
  if (rule.when === 'approval') return approvedAt;
  return rule.when === 'hours' ? new Date(submittedAt.getTime() + Number(rule.hours) * 3_600_000) : approvedAt ?? submittedAt;
}

/** Overtime as it counts for pay, from the value of overtime.rounding. What was entered is kept as it is. */
export function countedOvertime(rule: RuleValue, hours: number): number {
  if (rule.how === 'none') return hours;
  const step = Number(rule.minutes), minutes = Math.round(hours * 60);
  return ((rule.how === 'down' ? Math.floor(minutes / step) : Math.round(minutes / step)) * step) / 60;
}

export interface SheetEntry { statusId: string; hours: number; overtime: number; overtimeStatus: OvertimeStatus; /** Why HR refused it. */ overtimeNote?: string | null; remarks: string | null }
export interface SheetPerson {
  id: string; number: string; name: string; designation: string;
  /** Only where the rule shows it and the reader may see wages. */
  wage?: number | null;
  day: DayKind; limits: EntryLimits; entry: SheetEntry | null;
  /** A request to change this line waits for HR, or the line was changed after the sheet was locked. */
  correction?: 'pending' | 'approved';
  /** On approved leave that day. fixed = this reader may not change the line (rule leave.fixed). */
  /** The line was written by approved leave, or by medical leave. */
  leave?: { fixed: boolean; medical?: boolean };
}
/** Why nothing can be entered. */
export type SheetClosed = 'view' | 'future' | 'frozen' | 'late' | 'siteOff' | 'nobody';
/** GET and PUT /attendance/register. */
export interface Sheet {
  id: string | null; version: number; today: string; date: string; category: EmployeeCategory;
  site: { id: string; code: string; name: string; project: string | null };
  state: SheetState; approval: SheetApproval; late: boolean; closed: SheetClosed | null;
  submittedBy: string | null; submittedAt: string | null; approvedBy: string | null; lockedAt: string | null; reopened: boolean;
  deadline: string; pastDeadline: boolean; lateRule: 'allowed' | 'hr' | 'refused'; lockRule: RuleValue; rounding: RuleValue;
  mayApprove: boolean; /** The rule wants somebody else to approve it. */ needsOther: boolean; mayReopen: boolean; showWage: boolean;
  /** On a locked sheet: ask = a request goes to HR, now = it counts at once, no = may not. */
  correct: 'no' | 'ask' | 'now';
  statuses: Pick<AttendanceStatus, 'id' | 'code' | 'name' | 'nameUr' | 'meaning'>[];
  people: SheetPerson[];
}

// ---- After the sheet is locked: corrections, and the decision about overtime ----

export const CORRECTION_STATUSES = ['pending', 'approved', 'refused', 'cancelled'] as const;
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];
/** One person's mark, as it was or as it should be. */
export interface MarkShown { code: string; name: string; /** The status's name in Urdu, when the company gave one. */ nameUr: string | null; hours: number; overtime: number; remarks: string | null }
interface Listed { id: string; date: string; category: EmployeeCategory; site: { id: string; name: string }; employee: { id: string; number: string; name: string } }
export interface CorrectionRow extends Listed {
  /** null = the person was not marked. */
  old: MarkShown | null; wanted: MarkShown; reason: string; status: CorrectionStatus; /** Made from marks a phone sent without internet. */ fromPhone: boolean;
  requestedBy: string; requestedAt: string; decidedBy: string | null; decidedAt: string | null; note: string | null;
  /** Asked for and approved by the same person. */
  own: boolean; mayDecide: boolean; /** The rule wants somebody else to approve it. */ needsOther: boolean; mayCancel: boolean;
}
export interface OvertimeRow extends Listed {
  mark: MarkShown; status: OvertimeStatus; enteredBy: string | null; decidedBy: string | null; decidedAt: string | null; note: string | null; needsOther: boolean;
}

// ---- Looking back: the sheets that were entered, a month by person, and what was never sent ----

/** One sheet in Attendance History. */
export interface SheetRow {
  id: string; date: string; category: EmployeeCategory; site: { id: string; name: string };
  state: Exclude<SheetState, 'new'>; late: boolean; approval: SheetApproval; submittedBy: string | null; submittedAt: string | null;
  people: number; counts: Partial<Record<StatusMeaning, number>>; overtime: number; /** Of that, not decided yet. */ overtimeWaiting: number; /** Lines changed after it was locked. */ corrected: number;
}

/** One person on one day of a month. null in the list = not at a site the reader may see. */
export interface MonthDay {
  siteId: string;
  mark: (MarkShown & { meaning: StatusMeaning; overtimeStatus: OvertimeStatus; /** The sheet is not submitted. */ draft: boolean }) | null;
  /** Why nobody needs a mark there: the name of the holiday. Only while there is none. */
  off: string | null;
}
export interface MonthPerson { id: string; number: string; name: string; category: EmployeeCategory; designation: string; /** Day 1 first. */ days: (MonthDay | null)[] }

/** A month added up. Overtime that was refused counts nowhere; what nobody has decided about stands apart. */
export function monthTotals(days: (MonthDay | null)[]) {
  const t = { present: 0, half: 0, absent: 0, leave: 0, holiday: 0, hours: 0, overtime: 0, overtimeWaiting: 0 };
  for (const d of days) {
    const m = d?.mark;
    if (!m) continue;
    t[m.meaning === 'paid_leave' || m.meaning === 'unpaid_leave' || m.meaning === 'medical' ? 'leave' : m.meaning] += 1;
    t.hours += Math.round(m.hours * 100);
    if (m.overtimeStatus !== 'refused') t[m.overtimeStatus === 'approved' ? 'overtime' : 'overtimeWaiting'] += Math.round(m.overtime * 100);
  }
  return { ...t, hours: t.hours / 100, overtime: t.overtime / 100, overtimeWaiting: t.overtimeWaiting / 100 };
}

/** new = nothing entered, draft = started, reopened = HR opened it again, waiting = HR must approve it, people = submitted, but somebody on it has no mark. */
export type PendingState = 'new' | 'draft' | 'reopened' | 'waiting' | 'people';
export const PENDING_DUE = ['overdue', 'open', 'hr'] as const;
export interface PendingRow {
  id: string; date: string; category: EmployeeCategory; site: { id: string; name: string; project: string | null };
  state: PendingState; /** overdue = after the deadline, open = still in time, hr = waits for approval. */ due: (typeof PENDING_DUE)[number];
  people: number; marked: number; /** Local time, like Sheet.deadline. */ deadline: string; submittedBy: string | null;
  /** The phone number only for people who may approve attendance there. */
  timekeepers: { name: string; phone: string | null }[];
}

export interface SheetSite { id: string; code: string; name: string; project: { id: string; name: string } | null; isActive: boolean; mayEnter: boolean }

// ---- Without internet: what the phone keeps, sends and is told ----

/** A line as the phone last had it from the server. */
export interface LineValues { statusId: string; hours: number; overtime: number; remarks: string | null }
/** GET /attendance/offline: what a phone keeps to enter attendance without internet. Wages are left out. */
export interface OfflinePack {
  madeAt: string; today: string; timezone: string; userId: string;
  /** offlineSignIn: may they go on entering after the sign-in has ended? */
  afterSignIn: boolean;
  sites: SheetSite[]; sheets: Sheet[];
}
/** POST /attendance/offline: the marks of one sheet, made on the phone. `id` is made on the phone; sent again, it gets the same answer. */
export interface PhoneSend {
  id: string; siteId: string; date: string; category: EmployeeCategory; madeAt: string; submit: boolean;
  entries: { employeeId: string; statusId: string | null; hours?: number; overtime?: number; remarks?: string | null; /** What the phone had for this line; null = not marked. */ was: LineValues | null }[];
}
/** Why one line of a send was not entered. */
export type DroppedWhy = 'notHere' | 'wrong' | 'clash' | 'locked' | 'waits' | 'leave';
export interface SendResult {
  /** Lines entered as sent. */
  saved: number;
  /** Lines that became a correction request for HR. */
  /** `line`: its place in the send's entries. */
  corrections: { line: number; name: string }[];
  dropped: { line: number; name: string; why: DroppedWhy; message?: string }[];
  /** The sheet was submitted (or was already). */
  submitted: boolean;
  /** Submitting was asked, but this many people have no mark: saved as a draft. */
  notSubmitted?: number;
  /** The sheet came in after its deadline and is marked late. */
  late?: boolean;
  receivedAt: string;
}
