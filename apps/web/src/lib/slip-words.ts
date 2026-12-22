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

/** Urdu for each kind of line on a slip. */
export const LINE_UR: Record<string, string> = {
  days: 'کام کے دن', holidays: 'تنخواہ والی چھٹیاں', leave: 'تنخواہ والی رخصت', medical: 'طبی رخصت', holidayWork: 'چھٹی کے دن کام',
  overtime: 'اوور ٹائم', allowance: 'الاؤنس', deduction: 'کٹوتی', adjustment: 'دیگر رقم', advance: 'ایڈوانس کی واپسی', rounding: 'رقم پوری کرنا',
};
