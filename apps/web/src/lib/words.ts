import type { Language } from './language';

/**
 * The words of the screens a timekeeper uses, in English and Urdu. The register's own words are in register.ts (WORDS).
 * `pnpm --filter @wfp/web words` writes all of them to docs/urdu-words.md, for an Urdu reader to check.
 * An Urdu sentence keeps the plain style of the English one: short, says what to do next.
 */

// ---- Shared parts: filter box, pager, notes under a table, export buttons ----

const uiEn = {
  filter: 'Filter this list', loading: 'Loading…', nothing: 'Nothing here yet.', wrong: 'Something went wrong.',
  previous: 'Previous', next: 'Next', pageOf: (p: number, n: number) => `page ${p} of ${n}`, filtered: (q: string) => `Filter: ${q}`,
  print: 'Print', printTip: 'Print (Ctrl+P)', pdfTip: 'Download as a PDF file', excelTip: 'Download as an Excel file', email: 'Email', emailTip: 'Send the PDF by email', exportGroup: 'Print and export', making: 'Making…',
  ok: 'OK', cancel: 'Cancel',
};
export type UiWords = typeof uiEn;
const uiUr: UiWords = {
  filter: 'اس فہرست میں تلاش کریں', loading: 'کھل رہا ہے…', nothing: 'ابھی یہاں کچھ نہیں۔', wrong: 'کچھ غلط ہو گیا۔',
  previous: 'پچھلا صفحہ', next: 'اگلا صفحہ', pageOf: (p, n) => `صفحہ ${p} (کل ${n})`, filtered: (q) => `تلاش: ${q}`,
  print: 'پرنٹ', printTip: 'پرنٹ کریں (Ctrl+P)', pdfTip: 'PDF فائل ڈاؤن لوڈ کریں', excelTip: 'Excel فائل ڈاؤن لوڈ کریں', email: 'ای میل', emailTip: 'PDF ای میل سے بھیجیں', exportGroup: 'پرنٹ اور فائل', making: 'بن رہی ہے…',
  ok: 'ٹھیک ہے', cancel: 'رہنے دیں',
};
export const UI_WORDS: Record<Language, UiWords> = { en: uiEn, ur: uiUr };

// ---- The frame: menu, user menu, top bar ----

const shellEn = {
  home: 'Home', favourites: 'Favourites', profile: 'My profile and theme', notifications: 'Notifications', manual: 'User manual', signOut: 'Sign out',
  language: 'Language', back: 'Back', openMenu: 'Open menu', allSites: 'All sites', workingSite: 'Working site', workingSiteTip: 'Forms and lists start on this site',
  today: "Today, in the company's time zone", search: 'Search anything: names, codes, pages…', user: 'User', owner: 'Super Administrator',
  addFavourite: 'Add to Favourites', removeFavourite: 'Remove from Favourites',
  demo: 'Demo company: made-up people, for practice. Real attendance and pay go in your own company.',
  addPage: (page: string) => `Add ${page} to Favourites`, removePage: (page: string) => `Remove ${page} from Favourites`,
};
export type ShellWords = typeof shellEn;
const shellUr: ShellWords = {
  home: 'ہوم', favourites: 'پسندیدہ', profile: 'میری پروفائل اور تھیم', notifications: 'اطلاعات', manual: 'ہدایت نامہ', signOut: 'لاگ آؤٹ',
  language: 'زبان', back: 'واپس', openMenu: 'مینو کھولیں', allSites: 'سب سائٹیں', workingSite: 'کام کی سائٹ', workingSiteTip: 'فارم اور فہرستیں اسی سائٹ سے شروع ہوتی ہیں',
  today: 'آج، کمپنی کے وقت کے مطابق', search: 'نام، کوڈ یا صفحہ تلاش کریں…', user: 'صارف', owner: 'سپر ایڈمنسٹریٹر',
  demo: 'نمونے کی کمپنی: فرضی لوگ، مشق کے لیے۔ اصل حاضری اور تنخواہ اپنی کمپنی میں درج کریں۔',
  addFavourite: 'پسندیدہ میں شامل کریں', removeFavourite: 'پسندیدہ سے نکالیں',
  addPage: (page) => `${page} کو پسندیدہ میں شامل کریں`, removePage: (page) => `${page} کو پسندیدہ سے نکالیں`,
};
export const SHELL_WORDS: Record<Language, ShellWords> = { en: shellEn, ur: shellUr };

/** Menu groups and pages in Urdu; a page not listed keeps its English name. */
export const MENU_UR: Record<string, string> = {
  workforce: 'افرادی قوت', time: 'حاضری اور چھٹی', payroll: 'تنخواہیں', reports: 'رپورٹیں', setup: 'ترتیبات',
  '/attendance/daily': 'روزانہ حاضری', '/attendance/history': 'حاضری کا ریکارڈ', '/attendance/pending': 'باقی حاضری', '/attendance/corrections': 'درستگیاں',
  '/attendance/overtime': 'اوور ٹائم کی منظوری', '/employees/labor': 'مزدور', '/employees/staff': 'عملہ', '/employees/transfers': 'سائٹ تبادلے',
  '/leave': 'چھٹی', '/medical-leave': 'بیماری کی چھٹی', '/projects': 'منصوبے اور سائٹیں', '/reports': 'رپورٹیں', '/reports/daily-cost': 'روزانہ لاگت', '/reports/site-comparison': 'سائٹوں کا موازنہ', '/reports/monthly-expenses': 'ماہانہ اخراجات',
  '/payroll/labor': 'مزدوروں کی اجرت', '/payroll/staff': 'عملے کی تنخواہ', '/payroll/approval': 'تنخواہ کی منظوری', '/payroll/history': 'تنخواہوں کا ریکارڈ', '/payroll/advances': 'ایڈوانس',
};

// ---- Home ----

const homeEn = {
  hello: (name: string) => `Hello, ${name}`, noSites: 'You have no sites yet. Ask your administrator to give you access.',
  yourSite: 'Your site', yourSites: 'Your sites', later: 'Still being built', phase: (n: string) => `Phase ${n}`,
  overdue: (n: number) => (n === 1 ? '1 attendance sheet is overdue' : `${n} attendance sheets are overdue`),
  transfers: (n: number) => `${n === 1 ? '1 site transfer waits' : `${n} site transfers wait`} for your approval`,
  rules: (n: number) => `${n === 1 ? '1 rule change waits' : `${n} rule changes wait`} for your approval`,
};
export type HomeWords = typeof homeEn;
const homeUr: HomeWords = {
  hello: (name) => `السلام علیکم، ${name}`, noSites: 'ابھی آپ کو کوئی سائٹ نہیں دی گئی۔ اپنے ایڈمنسٹریٹر سے رسائی مانگیں۔',
  yourSite: 'آپ کی سائٹ', yourSites: 'آپ کی سائٹیں', later: 'ابھی بن رہے ہیں', phase: (n) => `مرحلہ ${n}`,
  overdue: (n) => `${n} حاضری شیٹ کا وقت گزر چکا ہے`,
  transfers: (n) => `${n} سائٹ تبادلے آپ کی منظوری کے منتظر ہیں`,
  rules: (n) => `${n} اصولوں کی تبدیلیاں آپ کی منظوری کی منتظر ہیں`,
};
export const HOME_WORDS: Record<Language, HomeWords> = { en: homeEn, ur: homeUr };

// ---- Sign-in ----

const loginEn = {
  userId: 'User ID', password: 'Password', signIn: 'Sign in', signingIn: 'Signing in…', back: 'Back',
  phoneHelp: 'Open the authenticator app on your phone and type the six digits it shows.', recoveryHelp: 'Type one of the recovery codes you saved. Each works once.',
  phoneCode: 'Code from your phone', recoveryCode: 'Recovery code', noPhone: 'I do not have my phone', usePhone: 'Use my phone', partOf: 'Part of',
  mobile: 'Mobile number', pin: 'PIN (6 digits)', withPin: 'Sign in with mobile number and PIN', withId: 'Sign in with User ID and password',
};
export type LoginWords = typeof loginEn;
const loginUr: LoginWords = {
  userId: 'یوزر آئی ڈی', password: 'پاس ورڈ', signIn: 'لاگ اِن کریں', signingIn: 'لاگ اِن ہو رہا ہے…', back: 'واپس',
  phoneHelp: 'اپنے فون میں authenticator ایپ کھولیں اور اس میں دکھائے گئے چھ ہندسے لکھیں۔', recoveryHelp: 'اپنے محفوظ کیے ہوئے ریکوری کوڈز میں سے ایک لکھیں۔ ہر کوڈ ایک بار چلتا ہے۔',
  phoneCode: 'فون والا کوڈ', recoveryCode: 'ریکوری کوڈ', noPhone: 'میرے پاس فون نہیں ہے', usePhone: 'فون استعمال کریں', partOf: 'کا حصہ',
  mobile: 'موبائل نمبر', pin: 'پن (چھ ہندسے)', withPin: 'موبائل نمبر اور پن سے لاگ اِن کریں', withId: 'یوزر آئی ڈی اور پاس ورڈ سے لاگ اِن کریں',
};
export const LOGIN_WORDS: Record<Language, LoginWords> = { en: loginEn, ur: loginUr };

// ---- Lists of attendance: History, Pending, Corrections ----

const listsEn = {
  site: 'Site', allSites: 'All sites', project: 'Project', allProjects: 'All projects', laborOrStaff: 'Labor or staff', both: 'Labor and staff', labor: 'Labor', staff: 'Staff', state: 'State', from: 'From', to: 'To',
  date: 'Date', who: 'Who', name: 'Name', overtime: 'Overtime', hours: (h: number) => `${h} h`, today: 'Today', open: 'Open', status: 'Status',
  person: 'person', people: 'people', peopleCount: (n: number) => (n === 1 ? '1 person' : `${n} people`), sheet: 'sheet', sheets: 'sheets',
  fromDate: (d: string) => `from ${d}`, toDate: (d: string) => `to ${d}`,

  history: 'Attendance History', historySub: 'What was entered, day by day or a whole month by person.', show: 'Show', days: 'Days', month: 'Month',
  states: { all: 'All sheets', frozen: 'Locked', submitted: 'Submitted, not locked', draft: 'Drafts', late: 'Submitted late', waiting: 'Waiting for approval' },
  sheetsTitle: 'Attendance sheets', marks: 'Marks', submittedBy: 'Submitted by', corrected: (n: number) => `${n} corrected`, otWaits: (h: number) => `${h} h waits`,
  late: 'Late', waitsApproval: 'Waits for approval', noneYet: 'No attendance has been entered yet.', noSheets: 'No sheets match.',
  monthTitle: (category: string, month: string) => `Attendance, ${category}, ${month}`,
  present: 'Present', half: 'Half', absent: 'Absent', leave: 'Leave', holiday: 'Holiday', otWaitsPlus: (h: number) => `+${h} waits`,
  noOne: 'No one found.', nobodyWorked: 'Nobody worked here in this month.',
  legendHelp: 'A number with + is overtime in hours. Pale marks are drafts. A dot means not marked, a dash not at this site. Press a mark to open that day.',
  otPlus: '+ overtime in hours', notHere: 'not at this site', notMarked: 'not marked', toCome: 'to come', draftMark: '(draft)',
  monthBefore: 'Month before', monthAfter: 'Month after',

  pending: 'Pending Submissions', pendingSub: 'Days that need an attendance sheet and have no finished one.', pendingTitle: 'Pending attendance', everything: 'Everything pending',
  due: { overdue: 'Overdue', open: 'Still in time', hr: 'Waits for approval' }, missing: 'What is missing', submitBy: 'Submit by', timekeeper: 'Timekeeper', nobodyNamed: 'Nobody named',
  allIn: 'Nothing is missing. Every sheet of these days is in.', nothingMatches: 'Nothing matches.', openDay: (site: string, date: string, category: string) => `Open ${site}, ${date}, ${category}`,

  corrections: 'Corrections', correctionsTitle: 'Attendance corrections',
  correctionsSub: 'Changes to days that are already locked, and marks from a phone without internet that met another change. To ask for one, open the day in',
  correctionsSub2: 'and press Correct.', daily: 'Daily Attendance',
  show2: { all: 'All corrections', pending: 'Waiting for approval', approved: 'Corrected', refused: 'Refused', cancelled: 'Withdrawn' },
  was: 'Was', shouldBe: 'Should be', reason: 'Reason', askedBy: 'Asked by', fromPhone: 'from a phone without internet', sameDecider: 'asked and approved by the same person',
  decidedBy: (n: string) => `by ${n}`, someoneElse: 'Someone else must approve it', approve: 'Approve', refuse: 'Refuse', withdraw: 'Withdraw',
  pickNone: 'Pick none', pickAll: 'Pick all waiting', approvePicked: (n: number) => `Approve ${n} picked`, pick: (what: string) => `Pick ${what}`,
  noCorrections: 'No corrections yet.', noCorrectionsMatch: 'No corrections match.', correction: 'correction', correctionsMany: 'corrections',
  askWithdraw: (name: string, date: string) => `Withdraw the request for ${name} on ${date}?`, withdrawn: 'Withdrawn.',
};
export type ListWords = typeof listsEn;
const listsUr: ListWords = {
  site: 'سائٹ', allSites: 'سب سائٹیں', project: 'منصوبہ', allProjects: 'سب منصوبے', laborOrStaff: 'مزدور یا عملہ', both: 'مزدور اور عملہ', labor: 'مزدور', staff: 'عملہ', state: 'حالت', from: 'سے', to: 'تک',
  date: 'تاریخ', who: 'کون', name: 'نام', overtime: 'اوور ٹائم', hours: (h) => `${h} گھنٹے`, today: 'آج', open: 'کھولیں', status: 'حالت',
  person: 'فرد', people: 'افراد', peopleCount: (n) => `${n} افراد`, sheet: 'شیٹ', sheets: 'شیٹیں',
  fromDate: (d) => `${d} سے`, toDate: (d) => `${d} تک`,

  history: 'حاضری کا ریکارڈ', historySub: 'جو حاضری لگی، دن بہ دن، یا ہر فرد کا پورا مہینہ۔', show: 'دکھائیں', days: 'دن', month: 'مہینہ',
  states: { all: 'سب شیٹیں', frozen: 'بند', submitted: 'جمع شدہ، ابھی بند نہیں', draft: 'نامکمل', late: 'دیر سے جمع', waiting: 'منظوری باقی' },
  sheetsTitle: 'حاضری شیٹیں', marks: 'حاضری', submittedBy: 'جمع کرانے والا', corrected: (n) => `${n} درست کی گئیں`, otWaits: (h) => `${h} گھنٹے منظوری باقی`,
  late: 'دیر سے', waitsApproval: 'منظوری باقی', noneYet: 'ابھی کوئی حاضری نہیں لگی۔', noSheets: 'کوئی شیٹ نہیں ملی۔',
  monthTitle: (category, month) => `حاضری، ${category}، ${month}`,
  present: 'حاضر', half: 'آدھا دن', absent: 'غیر حاضر', leave: 'چھٹی', holiday: 'تعطیل', otWaitsPlus: (h) => `+${h} منظوری باقی`,
  noOne: 'کوئی نہیں ملا۔', nobodyWorked: 'اس مہینے یہاں کسی نے کام نہیں کیا۔',
  legendHelp: '+ والا عدد اوور ٹائم کے گھنٹے ہیں۔ ہلکے رنگ والی حاضری نامکمل ہے۔ نقطے کا مطلب ہے حاضری نہیں لگی، لکیر کا مطلب ہے اس سائٹ پر نہیں تھا۔ وہ دن کھولنے کے لیے حاضری پر دبائیں۔',
  otPlus: '+ اوور ٹائم کے گھنٹے', notHere: 'اس سائٹ پر نہیں', notMarked: 'حاضری نہیں لگی', toCome: 'ابھی آنا ہے', draftMark: '(نامکمل)',
  monthBefore: 'پچھلا مہینہ', monthAfter: 'اگلا مہینہ',

  pending: 'باقی حاضری', pendingSub: 'وہ دن جن کی حاضری شیٹ ابھی مکمل نہیں ہوئی۔', pendingTitle: 'باقی حاضری', everything: 'سب باقی',
  due: { overdue: 'وقت گزر گیا', open: 'ابھی وقت ہے', hr: 'منظوری باقی' }, missing: 'کیا باقی ہے', submitBy: 'کب تک جمع کرانی ہے', timekeeper: 'ٹائم کیپر', nobodyNamed: 'کوئی مقرر نہیں',
  allIn: 'کچھ باقی نہیں۔ ان دنوں کی سب شیٹیں آ چکی ہیں۔', nothingMatches: 'کچھ نہیں ملا۔', openDay: (site, date, category) => `${site}، ${date}، ${category} کھولیں`,

  corrections: 'درستگیاں', correctionsTitle: 'حاضری کی درستگیاں',
  correctionsSub: 'بند ہو چکے دنوں کی تبدیلیاں، اور بغیر انٹرنیٹ فون سے آئی وہ حاضری جو کسی اور تبدیلی سے ٹکرا گئی۔ درستگی مانگنے کے لیے وہ دن',
  correctionsSub2: 'میں کھولیں اور "درست کریں" دبائیں۔', daily: 'روزانہ حاضری',
  show2: { all: 'سب درستگیاں', pending: 'منظوری باقی', approved: 'درست کی گئیں', refused: 'نامنظور', cancelled: 'واپس لے لی گئیں' },
  was: 'پہلے تھا', shouldBe: 'ہونا چاہیے', reason: 'وجہ', askedBy: 'کس نے مانگی', fromPhone: 'بغیر انٹرنیٹ فون سے', sameDecider: 'ایک ہی فرد نے مانگی اور منظور کی',
  decidedBy: (n) => `${n} نے`, someoneElse: 'اسے کوئی اور منظور کرے گا', approve: 'منظور کریں', refuse: 'نامنظور کریں', withdraw: 'واپس لیں',
  pickNone: 'کوئی نہ چنیں', pickAll: 'سب باقی چنیں', approvePicked: (n) => `${n} چنی ہوئی منظور کریں`, pick: (what) => `${what} چنیں`,
  noCorrections: 'ابھی کوئی درستگی نہیں۔', noCorrectionsMatch: 'کوئی درستگی نہیں ملی۔', correction: 'درستگی', correctionsMany: 'درستگیاں',
  askWithdraw: (name, date) => `${date} کو ${name} کی درخواست واپس لیں؟`, withdrawn: 'واپس لے لی گئی۔',
};
export const LIST_WORDS: Record<Language, ListWords> = { en: listsEn, ur: listsUr };

// ---- Notifications page (the notifications themselves are in @wfp/shared, notificationText) ----

const notesEn = {
  title: 'Notifications', unread: (n: number) => `${n} unread`, allRead: 'All read', markAllRead: 'Mark all read', show: 'Show', all: 'All', unreadOnly: 'Unread',
  choose: 'Choose what you get', notification: 'Notification', when: 'When', state: 'State', read: 'Read', unreadBadge: 'Unread', open: 'Open', markRead: 'Mark read', markUnread: 'Mark unread',
  nothingMatches: 'Nothing matches.', nothingUnread: 'Nothing unread.', none: 'No notifications yet. They come when something needs your attention.', one: 'notification', many: 'notifications',
  printAll: 'All', printUnread: 'Unread only',
};
export type NoteWords = typeof notesEn;
const notesUr: NoteWords = {
  title: 'اطلاعات', unread: (n) => `${n} نہیں پڑھی گئیں`, allRead: 'سب پڑھ لی گئیں', markAllRead: 'سب کو پڑھا ہوا کریں', show: 'دکھائیں', all: 'سب', unreadOnly: 'نہیں پڑھی گئیں',
  choose: 'کون سی اطلاعات ملیں، چنیں', notification: 'اطلاع', when: 'کب', state: 'حالت', read: 'پڑھ لی', unreadBadge: 'نہیں پڑھی', open: 'کھولیں', markRead: 'پڑھا ہوا کریں', markUnread: 'نہ پڑھا ہوا کریں',
  nothingMatches: 'کچھ نہیں ملا۔', nothingUnread: 'کوئی بغیر پڑھی اطلاع نہیں۔', none: 'ابھی کوئی اطلاع نہیں۔ جب کسی چیز پر آپ کی توجہ چاہیے ہو گی تو اطلاع آئے گی۔', one: 'اطلاع', many: 'اطلاعات',
  printAll: 'سب', printUnread: 'صرف نہیں پڑھی گئیں',
};
export const NOTE_WORDS: Record<Language, NoteWords> = { en: notesEn, ur: notesUr };
