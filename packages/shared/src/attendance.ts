import type { EmployeeCategory } from './employees';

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
