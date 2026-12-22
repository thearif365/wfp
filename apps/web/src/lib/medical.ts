import type { MedicalStatus } from '@wfp/shared';
import type { Language } from './language';

export const MEDICAL = '/api/v1/medical-leave';

export const MEDICAL_STATE: Record<MedicalStatus, { text: string; ur: string; tone: 'ok' | 'warn' | 'neutral' }> = {
  pending: { text: 'Waiting', ur: 'ایچ آر کی منظوری باقی', tone: 'warn' }, approved: { text: 'Approved', ur: 'منظور', tone: 'ok' },
  refused: { text: 'Refused', ur: 'نامنظور', tone: 'neutral' }, cancelled: { text: 'Cancelled', ur: 'منسوخ', tone: 'neutral' },
};

/**
 * The words of the timekeeper's medical leave screen, in English and Urdu (right to left). Listed for checking in docs/urdu-words.md.
 * HR's list of medical leave is an office screen and stays in English.
 */
const dayWords = (n: number) => (n === 1 ? '1 day' : `${n} days`);
const en = {
  title: 'Medical leave', intro: 'Somebody is ill? Report it here. HR decides; it then goes on the register.',
  report: 'Report medical leave', site: 'Site', who: 'Who is ill?', find: 'Find a name or number', other: 'Pick someone else', nobody: 'No one found.',
  from: 'First day', to: 'Last day', note: 'What is wrong? What did the doctor say?', photo: 'Photo of the medical certificate', photoHint: 'If there is one. You can also add it later.',
  takePhoto: 'Take or pick a photo', changePhoto: 'Another photo', send: 'Send to HR', sending: 'Sending…', back: 'Back',
  counted: (n: number) => `${dayWords(n)} of medical leave.`, paid: (n: number) => `${dayWords(n)} paid.`, unpaid: 'Not paid.',
  needed: 'A medical certificate is needed. Add the photo now or later; HR can only approve it then.',
  pickWho: 'Pick who is ill.', pickDays: 'Pick the first and last day.', writeNote: 'Write what is wrong.',
  sent: 'Sent to HR.', sentOnRegister: 'Sent. It is on the register.', photoSent: 'Photo added.', photoFailed: 'The report is sent, but the photo was not. Add it again from the list below.',
  yours: 'Reported at your sites', none: 'Nothing reported yet.', certificate: 'Certificate', added: 'Added', missing: 'Needed: add the photo', addPhoto: 'Add photo', look: 'Look',
  comment: 'HR', reportedBy: (name: string) => `Reported by ${name}`, withdraw: 'Withdraw', askWithdraw: 'Withdraw this report?', yes: 'Yes, withdraw', withdrawn: 'Withdrawn.',
  noSignal: 'No connection. Medical leave needs a signal: try again when there is one.',
};
export type MedicalWords = typeof en;
const ur: MedicalWords = {
  title: 'بیماری کی چھٹی', intro: 'کوئی بیمار ہے؟ یہاں اطلاع دیں۔ ایچ آر فیصلہ کرے گا، پھر یہ حاضری رجسٹر میں آ جائے گی۔',
  report: 'بیماری کی چھٹی کی اطلاع دیں', site: 'سائٹ', who: 'کون بیمار ہے؟', find: 'نام یا نمبر تلاش کریں', other: 'کسی اور کو چنیں', nobody: 'کوئی نہیں ملا۔',
  from: 'پہلا دن', to: 'آخری دن', note: 'کیا تکلیف ہے؟ ڈاکٹر نے کیا کہا؟', photo: 'میڈیکل سرٹیفکیٹ کی تصویر', photoHint: 'اگر ہو۔ آپ اسے بعد میں بھی لگا سکتے ہیں۔',
  takePhoto: 'تصویر لیں یا چنیں', changePhoto: 'دوسری تصویر', send: 'ایچ آر کو بھیجیں', sending: 'بھیجا جا رہا ہے…', back: 'واپس',
  counted: (n) => `${n} دن کی بیماری کی چھٹی۔`, paid: (n) => `${n} دن تنخواہ کے ساتھ۔`, unpaid: 'بغیر تنخواہ۔',
  needed: 'میڈیکل سرٹیفکیٹ ضروری ہے۔ تصویر ابھی یا بعد میں لگائیں؛ اس کے بعد ہی ایچ آر منظور کر سکتا ہے۔',
  pickWho: 'چنیں کہ کون بیمار ہے۔', pickDays: 'پہلا اور آخری دن چنیں۔', writeNote: 'لکھیں کہ کیا تکلیف ہے۔',
  sent: 'ایچ آر کو بھیج دیا گیا۔', sentOnRegister: 'بھیج دیا گیا۔ یہ رجسٹر میں آ گئی ہے۔', photoSent: 'تصویر لگ گئی۔', photoFailed: 'اطلاع چلی گئی، مگر تصویر نہیں گئی۔ نیچے کی فہرست سے دوبارہ لگائیں۔',
  yours: 'آپ کی سائٹوں کی اطلاعات', none: 'ابھی کوئی اطلاع نہیں۔', certificate: 'سرٹیفکیٹ', added: 'لگ گیا', missing: 'ضروری: تصویر لگائیں', addPhoto: 'تصویر لگائیں', look: 'دیکھیں',
  comment: 'ایچ آر', reportedBy: (name) => `اطلاع: ${name}`, withdraw: 'واپس لیں', askWithdraw: 'یہ اطلاع واپس لیں؟', yes: 'ہاں، واپس لیں', withdrawn: 'واپس لے لی گئی۔',
  noSignal: 'رابطہ نہیں ہے۔ بیماری کی چھٹی کے لیے سگنل ضروری ہے: سگنل آنے پر دوبارہ کوشش کریں۔',
};
export const MEDICAL_WORDS: Record<Language, MedicalWords> = { en, ur };
