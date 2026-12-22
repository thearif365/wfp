import type { EmployeeCategory } from '@wfp/shared';

/**
 * The words of the wage slip, which prints English and Urdu side by side. Listed for checking in docs/urdu-words.md.
 * Line labels come from the payroll in English (allowance names are the company's own words); the Urdu beside them
 * names the kind of line.
 */
export const SLIP = {
  title: ['Wage slip', 'اجرت کی پرچی'],
  draft: ['Draft: this payroll is not finalized yet', 'مسودہ: یہ اجرت ابھی حتمی نہیں ہوئی'],
  reversed: ['Reversed: this payroll was taken back', 'منسوخ: یہ اجرت واپس لے لی گئی'],
  number: ['Slip number', 'پرچی نمبر'],
  period: ['Pay period', 'اجرت کی مدت'],
  name: ['Name', 'نام'],
  father: ["Father's name", 'والد کا نام'],
  employee: ['Employee number', 'ملازم نمبر'],
  designation: ['Designation', 'عہدہ'],
  site: ['Site', 'سائٹ'],
  cnic: ['CNIC', 'شناختی کارڈ'],
  daysPaid: ['Days paid', 'ادا شدہ دن'],
  overtimeHours: ['Overtime hours', 'اوور ٹائم کے گھنٹے'],
  line: ['Line', 'تفصیل'],
  quantity: ['Quantity', 'تعداد'],
  rate: ['Rate', 'شرح'],
  amount: ['Amount', 'رقم'],
  gross: ['Gross wages', 'کل اجرت'],
  net: ['Net to pay', 'قابلِ ادائیگی رقم'],
  paidOn: ['Paid on', 'ادائیگی کی تاریخ'],
  notPaid: ['Not paid yet', 'ابھی ادا نہیں ہوئی'],
  sign: ['Signature or thumb', 'دستخط یا انگوٹھا'],
} as const;

/** The payslip of staff: the same words, but a salary for a month. */
export const SLIP_STAFF = {
  ...SLIP,
  title: ['Payslip', 'تنخواہ کی پرچی'],
  draft: ['Draft: this payroll is not finalized yet', 'مسودہ: یہ تنخواہ ابھی حتمی نہیں ہوئی'],
  reversed: ['Reversed: this payroll was taken back', 'منسوخ: یہ تنخواہ واپس لے لی گئی'],
  period: ['Salary month', 'تنخواہ کا مہینہ'],
  gross: ['Gross salary', 'کل تنخواہ'],
  sign: ['Signature', 'دستخط'],
} as const;
export const slipWords = (category: EmployeeCategory) => (category === 'staff' ? SLIP_STAFF : SLIP);

/** Urdu for each kind of line on a slip. */
export const LINE_UR: Record<string, string> = {
  days: 'کام کے دن', holidays: 'تنخواہ والی چھٹیاں', leave: 'تنخواہ والی رخصت', medical: 'طبی رخصت', holidayWork: 'چھٹی کے دن کام',
  overtime: 'اوور ٹائم', allowance: 'الاؤنس', deduction: 'کٹوتی', adjustment: 'دیگر رقم', advance: 'ایڈوانس کی واپسی', rounding: 'رقم پوری کرنا',
  salary: 'تنخواہ', absence: 'غیر حاضری کے دن', unpaidLeave: 'بلا تنخواہ رخصت', extraLeave: 'حد سے زیادہ رخصت', half: 'آدھے دن کا بلا تنخواہ حصہ',
  unpaidMedical: 'بلا تنخواہ طبی رخصت', unpaidHolidays: 'بلا تنخواہ چھٹیاں',
};
