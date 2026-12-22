import { can, hasRight, type AccessInfo } from './access';

/**
 * Notifications: something a person should know, shown in the app (the bell). Each kind says who may receive it; the company's
 * business rules say who does (settings notifySubmitted and notifyOverdue), and each person may switch kinds off on their profile.
 * Other channels (WhatsApp, SMS, email) are added in the API as a channel, which gets a delivery row per notification it sends.
 * The words are made here from the stored details, in English or Urdu, so every channel and both languages say the same.
 */
export const NOTIFICATION_KINDS = [
  { key: 'attendance.overdue', name: 'Attendance sheet overdue', about: 'A day of your site is past its deadline and not submitted yet.' },
  { key: 'attendance.submitted', name: 'Attendance sheet submitted', about: 'A sheet came in late, or waits for your approval. The company decides which sheets.' },
  { key: 'attendance.accepted', name: 'Late sheet accepted', about: 'HR accepted a sheet you submitted after its deadline.' },
  { key: 'attendance.reopened', name: 'Day opened again', about: 'HR opened a day of your site again, to be changed and submitted again.' },
  { key: 'correction.asked', name: 'Correction asked', about: 'Somebody asks to change a locked day, and waits for your decision.' },
  { key: 'correction.decided', name: 'Correction decided', about: 'HR approved or refused a correction you asked for.' },
  { key: 'medical.reported', name: 'Medical leave reported', about: 'Somebody reported medical leave at your site. It may wait for your decision.' },
  { key: 'medical.decided', name: 'Medical leave decided', about: 'HR approved, refused or commented on medical leave you reported.' },
  { key: 'leave.shortened', name: 'Leave shortened on the register', about: 'Somebody changed a day of approved leave or medical leave on the register, so it became shorter.' },
  { key: 'payroll.pending', name: 'Payroll waits for approval', about: 'A payroll was sent for approval, or is ready to be approved, and you may approve it.' },
  { key: 'payroll.decided', name: 'Payroll approved or sent back', about: 'A payroll you prepared was approved, or sent back with a note.' },
  { key: 'payroll.finalized', name: 'Payroll ready to pay', about: 'A payroll was finalized: its wages can be paid.' },
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]['key'];
export const NOTIFICATION_KEYS = NOTIFICATION_KINDS.map((k) => k.key) as NotificationKind[];

/** Could this person ever receive this kind (at some site)? Used for the switches on the profile. */
export function mayReceive(a: AccessInfo, kind: NotificationKind): boolean {
  const approves = can(a, 'attendance', 'view') && hasRight(a, 'attendance.approve');
  const enters = can(a, 'attendance', 'edit');
  if (kind === 'medical.reported') return can(a, 'medical', 'view') && hasRight(a, 'medical.approve');
  if (kind === 'medical.decided') return can(a, 'medical', 'edit');
  if (kind === 'leave.shortened') return (can(a, 'leave', 'view') && hasRight(a, 'leave.approve')) || (can(a, 'medical', 'view') && hasRight(a, 'medical.approve'));
  if (kind === 'payroll.pending') return can(a, 'payroll', 'view') && hasRight(a, 'payroll.approve');
  if (kind === 'payroll.decided') return can(a, 'payroll', 'edit');
  if (kind === 'payroll.finalized') return can(a, 'payroll', 'view') && hasRight(a, 'payroll.pay');
  if (kind === 'attendance.overdue') return approves || enters;
  if (kind === 'attendance.submitted' || kind === 'correction.asked') return approves;
  return enters;
}

/** What a notification is about. Names are copied when it is made: it reads the same after a rename. */
export interface NotificationData {
  site?: string;
  date?: string;
  category?: 'labor' | 'staff';
  /** Who did it. */
  by?: string;
  employee?: string;
  /** medical.*: the last day. */
  to?: string;
  /** medical.decided: HR only commented, nothing decided yet. */
  comment?: boolean;
  /** leave.shortened: medical leave, not leave. */
  medical?: boolean;
  /** leave.shortened: the days taken away. */
  dates?: string[];
  /** attendance.overdue: local "YYYY-MM-DD HH:MM". */
  deadline?: string;
  late?: boolean;
  waiting?: boolean;
  approved?: boolean;
  reason?: string | null;
  note?: string | null;
  /** payroll.*: its number, and what it is for (a site, a project or the whole company). */
  number?: string;
  place?: string;
}

export interface NotificationRow {
  id: string;
  kind: NotificationKind;
  data: NotificationData;
  link: string | null;
  createdAt: string;
  readAt: string | null;
}

export type NotificationLanguage = 'en' | 'ur';
const CATEGORY = { en: { labor: 'labor', staff: 'staff' }, ur: { labor: 'مزدور', staff: 'عملہ' } } as const;

/** Title and one or two sentences. `date` turns "YYYY-MM-DD" into the company's date format. */
export function notificationText(kind: NotificationKind, d: NotificationData, lang: NotificationLanguage, date: (iso: string) => string): { title: string; body: string } {
  const ur = lang === 'ur', sep = ur ? '، ' : ', ';
  const day = d.date ? date(d.date) : '';
  const sheet = [d.site, d.category && CATEGORY[lang][d.category], day].filter(Boolean).join(sep);
  const by = d.by ?? '';
  const end = ur ? '۔' : '.';
  const extra = (label: string, text?: string | null) => (text ? ` ${label}: ${text}${/[.۔?!]$/.test(text) ? '' : end}` : '');
  switch (kind) {
    case 'attendance.overdue': {
      const due = d.deadline ? `${date(d.deadline.slice(0, 10))} ${d.deadline.slice(11)}` : '';
      return ur
        ? { title: 'حاضری شیٹ کا وقت گزر گیا', body: `${sheet}: ابھی جمع نہیں ہوئی۔${due ? ` آخری وقت ${due} تھا۔` : ''}` }
        : { title: 'Attendance sheet overdue', body: `${sheet}: not submitted yet.${due ? ` It was due ${due}.` : ''}` };
    }
    case 'attendance.submitted':
      if (ur) return { title: d.waiting ? 'حاضری شیٹ آپ کی منظوری کی منتظر' : d.late ? 'حاضری شیٹ دیر سے آئی' : 'حاضری شیٹ جمع ہو گئی', body: `${sheet}: ${by} نے جمع کرائی۔${d.waiting ? ' منظور کریں یا دوبارہ کھولیں۔' : ''}` };
      return { title: d.waiting ? 'Attendance sheet waits for you' : d.late ? 'Late attendance sheet' : 'Attendance sheet submitted', body: `${sheet}: submitted by ${by}${d.late && d.waiting ? ', after the deadline' : ''}.${d.waiting ? ' Approve it, or open it again.' : ''}` };
    case 'attendance.accepted':
      return ur ? { title: 'دیر سے آئی شیٹ منظور', body: `${sheet}: ${by} نے منظور کر لی۔` } : { title: 'Late sheet accepted', body: `${sheet}: accepted by ${by}.` };
    case 'attendance.reopened':
      return ur
        ? { title: 'دن دوبارہ کھل گیا', body: `${sheet}: ${by} نے دوبارہ کھولا۔${extra('وجہ', d.reason)} درست کر کے دوبارہ جمع کرائیں۔` }
        : { title: 'Day opened again', body: `${sheet}: opened again by ${by}.${extra('Reason', d.reason)} Change it and submit it again.` };
    case 'correction.asked':
      return ur ? { title: 'درستگی کی درخواست', body: `${d.employee}${sep}${sheet}: ${by} نے درخواست کی۔` } : { title: 'Correction asked', body: `${d.employee}, ${sheet}: asked by ${by}.` };
    case 'correction.decided':
      return ur
        ? { title: d.approved ? 'درستگی منظور' : 'درستگی نامنظور', body: `${d.employee}${sep}${sheet}: ${by} نے ${d.approved ? 'منظور' : 'نامنظور'} کی۔${extra('نوٹ', d.note)}` }
        : { title: d.approved ? 'Correction approved' : 'Correction refused', body: `${d.employee}, ${sheet}: ${d.approved ? 'approved' : 'refused'} by ${by}.${extra('Note', d.note)}` };
    case 'medical.reported': {
      const when = d.to && d.to !== d.date ? (ur ? `${day} سے ${date(d.to)} تک` : `${day} to ${date(d.to)}`) : day;
      return ur
        ? { title: d.waiting ? 'بیماری کی چھٹی آپ کی منظوری کی منتظر' : 'بیماری کی چھٹی کی اطلاع', body: `${d.employee}${sep}${d.site}${sep}${when}: ${by} نے اطلاع دی۔${extra('نوٹ', d.note)}` }
        : { title: d.waiting ? 'Medical leave waits for you' : 'Medical leave reported', body: `${d.employee}, ${d.site}, ${when}: reported by ${by}.${extra('Note', d.note)}` };
    }
    case 'medical.decided': {
      const when = d.to && d.to !== d.date ? (ur ? `${day} سے ${date(d.to)} تک` : `${day} to ${date(d.to)}`) : day;
      if (ur) return { title: d.comment ? 'بیماری کی چھٹی پر تبصرہ' : d.approved ? 'بیماری کی چھٹی منظور' : 'بیماری کی چھٹی نامنظور', body: `${d.employee}${sep}${when}: ${by} نے ${d.comment ? 'تبصرہ کیا' : d.approved ? 'منظور کی' : 'نامنظور کی'}۔${extra('تبصرہ', d.note)}` };
      return { title: d.comment ? 'Comment on medical leave' : d.approved ? 'Medical leave approved' : 'Medical leave refused', body: `${d.employee}, ${when}: ${d.comment ? 'comment' : d.approved ? 'approved' : 'refused'} by ${by}.${extra('Comment', d.note)}` };
    }
    case 'leave.shortened': {
      const days = (d.dates ?? []).map(date).join(sep);
      if (ur) return { title: d.medical ? 'بیماری کی چھٹی کم ہو گئی' : 'چھٹی کم ہو گئی', body: `${d.employee}${sep}${d.site}: ${days} رجسٹر پر ${by} نے بدلا۔ دیکھ لیں کہ یہ درست ہے۔` };
      return { title: d.medical ? 'Medical leave shortened' : 'Leave shortened', body: `${d.employee}, ${d.site}: ${days} changed on the register by ${by}. Check that this is right.` };
    }
    case 'payroll.pending': {
      const what = `${d.number}${sep}${d.place}${sep}${day}${ur ? ' سے ' : ' to '}${d.to ? date(d.to) : ''}`;
      return ur
        ? { title: 'تنخواہ منظوری کی منتظر', body: `${what}: ${by} نے منظوری کے لیے بھیجی۔ دیکھ کر منظور کریں یا واپس بھیجیں۔` }
        : { title: 'Payroll waits for approval', body: `${what}: sent by ${by}. Check it, then approve it or send it back.` };
    }
    case 'payroll.decided': {
      const what = `${d.number}${sep}${d.place}`;
      if (ur) return { title: d.approved ? 'تنخواہ منظور' : 'تنخواہ واپس بھیجی گئی', body: `${what}: ${by} نے ${d.approved ? 'منظور کی' : 'واپس بھیجی'}۔${extra('نوٹ', d.note)}` };
      return { title: d.approved ? 'Payroll approved' : 'Payroll sent back', body: `${what}: ${d.approved ? 'approved' : 'sent back'} by ${by}.${extra('Note', d.note)}${d.approved ? '' : ' Put it right and send it again.'}` };
    }
    case 'payroll.finalized': {
      const what = `${d.number}${sep}${d.place}`;
      return ur
        ? { title: 'تنخواہ ادائیگی کے لیے تیار', body: `${what}: ${by} نے حتمی کر دی۔ اجرت ادا کر کے ادا شدہ لگائیں۔` }
        : { title: 'Payroll ready to pay', body: `${what}: finalized by ${by}. Pay the wages, then mark them paid.` };
    }
  }
}
