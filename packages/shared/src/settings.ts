/**
 * Settings registry. Settings are DATA (stored in `platform_settings` and `company_settings`);
 * this file only lists which settings exist, who may change them, and their defaults.
 * Code reads a setting through the settings service, never a constant.
 */
export type SettingType = 'text' | 'number' | 'boolean' | 'select';

export interface SettingDef {
  key: string;
  label: string;
  type: SettingType;
  /**
   * Who changes it: the platform owner (assigned to a company: `platform`), the platform owner for the whole
   * installation (`system`, e.g. backups), or the Super Administrator (`company`).
   */
  scope: 'platform' | 'company' | 'system';
  options?: { value: string; label: string }[];
  default: string | number | boolean;
  /** Shown under the control. Keep `label` short (one line); put detail here. */
  help?: string;
  /** "rules": a business rule, shown under Business rules on the Company page. */
  group?: 'general' | 'rules';
  /** Heading the setting is listed under on the settings screens. */
  section?: string;
  /** Number settings: the smallest and largest value allowed (0 and no limit when left out). */
  min?: number;
  max?: number;
  /** May be left empty (text settings only). */
  optional?: boolean;
}

export const DATE_FORMATS = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'DD-MMM-YYYY'] as const;

export const SETTINGS: SettingDef[] = [
  // Assigned to each company by the platform owner (defaults come from platform_settings).
  { key: 'currency', label: 'Currency', type: 'text', scope: 'platform', section: 'Money, dates and time', default: 'PKR', help: 'Code shown on reports, e.g. PKR' },
  { key: 'currencySymbol', label: 'Currency symbol', type: 'text', scope: 'platform', section: 'Money, dates and time', default: 'Rs', help: 'Shown before amounts, e.g. Rs' },
  { key: 'dateFormat', label: 'Date format', type: 'select', scope: 'platform', section: 'Money, dates and time', default: 'DD/MM/YYYY',
    options: DATE_FORMATS.map((f) => ({ value: f, label: f })), help: 'How dates show on screens and paper' },
  { key: 'timezone', label: 'Time zone', type: 'text', scope: 'platform', section: 'Money, dates and time', default: 'Asia/Karachi', help: 'Decides "today" and the business day, e.g. Asia/Karachi' },
  { key: 'defaultTheme', label: 'Default theme', type: 'text', scope: 'platform', section: 'Look', default: 'site-office', help: 'For users who have not picked one' },
  { key: 'viewLock', label: 'Lock the view', type: 'boolean', scope: 'platform', section: 'Look', default: false,
    help: 'On: the Super Administrator cannot change the view (Classic or Modern) or where the menu sits.' },
  { key: 'maxSites', label: 'Site limit', type: 'number', scope: 'platform', section: 'Limits', default: 0, help: '0 = no limit' },
  { key: 'maxUsers', label: 'Active user limit', type: 'number', scope: 'platform', section: 'Limits', default: 0, help: 'Active users a company may have. 0 = no limit' },

  // The whole installation (platform owner): backups (Phase 9).
  { key: 'backupDaily', label: 'Daily backup', type: 'boolean', scope: 'system', section: 'Backups', default: true,
    help: 'Every day the API saves a full database backup and a backup file of each company.' },
  { key: 'backupTime', label: 'Backup time', type: 'text', scope: 'system', section: 'Backups', default: '02:00', help: 'Hour and minute, 24-hour clock, in the platform time zone' },
  { key: 'backupKeepDays', label: 'Keep backups for', type: 'number', scope: 'system', section: 'Backups', default: 14, help: 'Days. Older automatic backups are removed; backups made by hand are kept.' },

  // The whole installation (platform owner): branding. The logo is kept apart (platform_settings "brandLogo").
  { key: 'brandName', label: 'Product name', type: 'text', scope: 'system', section: 'Branding', default: 'Workforce & Payroll', help: 'Shown on the sign-in page, the menu and the browser tab' },
  { key: 'brandTagline', label: 'Tagline', type: 'text', scope: 'system', section: 'Branding', default: '', optional: true, help: 'A short line under the name on the sign-in page' },
  { key: 'brandColor', label: 'Brand colour', type: 'text', scope: 'system', section: 'Branding', default: '', optional: true, help: 'Like #10a37f. Buttons and links in the default theme. Empty = the theme\'s own colour' },
  { key: 'supportPhone', label: 'Support phone', type: 'text', scope: 'system', section: 'Branding', default: '', optional: true },
  { key: 'supportEmail', label: 'Support email', type: 'text', scope: 'system', section: 'Branding', default: '', optional: true },
  { key: 'supportWebsite', label: 'Website', type: 'text', scope: 'system', section: 'Branding', default: '', optional: true },
  { key: 'printFooter', label: 'Footer on printouts', type: 'text', scope: 'system', section: 'Branding', default: '', optional: true, help: 'A small line at the bottom of printed pages and PDFs. Empty = none' },

  // The whole installation (platform owner): demo companies and how a new company starts.
  { key: 'demoMark', label: 'How is a demo company marked?', type: 'select', scope: 'system', section: 'Demo and new companies', default: 'fence',
    options: [
      { value: 'fence', label: 'Mark and fence: a strip on every page and printout, and its payroll cannot be marked paid' },
      { value: 'strip', label: 'Strip only: a strip on every page and printout; payroll can be marked paid, to show every step' },
      { value: 'none', label: 'Nothing more: it looks like a live company (Demo stays on your company list)' },
    ],
    help: 'A demo company holds made-up people. Which companies are demo is set on Companies.' },
  { key: 'newCompanyStart', label: 'How does a new company start?', type: 'select', scope: 'system', section: 'Demo and new companies', default: 'checklist',
    options: [
      { value: 'checklist', label: 'Empty, with "Getting ready" on Home until it is ready to go live' },
      { value: 'copy', label: 'Copy the setup of a company: lists, attendance statuses, rules, holidays, number formats and business rules; never people or pay' },
      { value: 'empty', label: 'Empty only: no "Getting ready" list' },
    ],
    help: 'What Add company picks at first. You can still pick another way for each company you add.' },

  // Changed by the company's Super Administrator.
  { key: 'fiscalYearStartMonth', label: 'Financial year start month', type: 'number', scope: 'company', default: 7,
    help: '1-12 (7 = July). Document numbers restart each financial year.' },
  { key: 'phoneCountryCode', label: 'Phone country code', type: 'text', scope: 'company', default: '92',
    help: 'Digits only, e.g. 92 for Pakistan. Used to open WhatsApp for numbers saved like 0300-1234567.' },
  { key: 'passwordMinLength', label: 'Shortest password', type: 'number', scope: 'company', section: 'Sign-in', default: 8, min: 8, max: 64,
    help: 'Characters, 8 or more. Applies when a password is next set; passwords in use keep working.' },
  { key: 'lockoutAttempts', label: 'Wrong passwords before locking', type: 'number', scope: 'company', section: 'Sign-in', default: 5, min: 3, max: 20,
    help: 'In a row, 3 to 20. Then the account is locked for a while.' },
  { key: 'lockoutMinutes', label: 'Locked for', type: 'number', scope: 'company', section: 'Sign-in', default: 15, min: 1, max: 1440,
    help: 'Minutes. A Super Administrator can unlock sooner by setting a new password.' },
  { key: 'phoneCode', label: 'Phone code at sign-in', type: 'select', scope: 'company', section: 'Sign-in', default: 'choose',
    options: [{ value: 'choose', label: 'Each person decides' }, { value: 'owners', label: 'Required for Super Administrators' }, { value: 'everyone', label: 'Required for everyone' }],
    help: 'A second step after the password: six digits from an authenticator app. When required, people set it up before they can go on.' },
  { key: 'keeperSignIn', label: 'How do timekeepers sign in?', type: 'select', scope: 'company', group: 'rules', section: 'Sign-in', default: 'password',
    options: [
      { value: 'password', label: 'User ID and password, like everybody' },
      { value: 'pin', label: 'Also with their mobile number and a 6-digit PIN, set on Users' },
    ],
    help: 'A PIN is easier on a phone but easier to guess than a password: give one only to people who enter attendance. Wrong PINs lock the account like wrong passwords.' },
  { key: 'viewStyle', label: 'View', type: 'select', scope: 'company', section: 'Look', default: 'modern',
    options: [{ value: 'classic', label: 'Classic: plain and simple' }, { value: 'modern', label: 'Modern: cards and colour' }],
    help: 'How screens look for everyone in the company. Same fields and keys in both; each user keeps their own colours.' },
  { key: 'menuPlace', label: 'Menu', type: 'select', scope: 'company', section: 'Look', default: 'side',
    options: [{ value: 'side', label: 'On the left side' }, { value: 'top', label: 'Across the top' }],
    help: 'Where the menu sits on a computer, with either view. Phones always use the slide-in menu.' },
  { key: 'decimals', label: 'Money decimals', type: 'number', scope: 'company', default: 2, help: 'Decimal places shown for amounts' },
  { key: 'employeePrefixLabor', label: 'Labor number starts with', type: 'text', scope: 'company', section: 'Employee numbers', default: 'L', optional: true, help: 'Up to 6 letters or digits: L gives L-0001. Numbers already given stay.' },
  { key: 'employeePrefixStaff', label: 'Staff number starts with', type: 'text', scope: 'company', section: 'Employee numbers', default: 'S', optional: true, help: 'S gives S-0001. Numbers already given stay.' },
  { key: 'employeeNumberDigits', label: 'Digits in employee numbers', type: 'number', scope: 'company', section: 'Employee numbers', default: 4, min: 1, max: 8, help: '4 gives L-0001' },
  // Business rules.
  { key: 'cnicRequired', label: 'Who must have a CNIC number on record?', type: 'select', scope: 'company', group: 'rules', section: 'Employees', default: 'everyone',
    options: [{ value: 'everyone', label: 'Everyone' }, { value: 'staff', label: 'Staff only' }, { value: 'nobody', label: 'Nobody: it may be left empty' }],
    help: 'A CNIC that is typed in is always checked, and cannot belong to two people who are working.' },
  { key: 'documentWarnDays', label: 'Warn how many days before a document expires?', type: 'number', scope: 'company', group: 'rules', section: 'Employees', default: 30, min: 0, max: 365,
    help: 'For documents with a "Valid until" date, such as a CNIC. 0 = only when it has expired.' },
  { key: 'notifySubmitted', label: 'Which submitted attendance sheets should HR hear about?', type: 'select', scope: 'company', group: 'rules', section: 'Notifications', default: 'hr',
    options: [{ value: 'hr', label: 'Only those that came in late or wait for approval' }, { value: 'all', label: 'Every submitted sheet' }, { value: 'none', label: 'None' }],
    help: 'Sent to the people who may approve attendance at that site.' },
  { key: 'notifyOverdue', label: 'Who hears about an attendance sheet that is overdue?', type: 'select', scope: 'company', group: 'rules', section: 'Notifications', default: 'both',
    options: [{ value: 'both', label: 'The site\'s timekeepers and HR' }, { value: 'keeper', label: 'Only the timekeepers' }, { value: 'hr', label: 'Only HR' }, { value: 'none', label: 'Nobody' }],
    help: 'Once per day and site, when its deadline has passed. Timekeepers are those named on the site, or else whoever may enter its attendance.' },
  { key: 'notifyOptOut', label: 'May each person switch off kinds of notifications on their profile?', type: 'select', scope: 'company', group: 'rules', section: 'Notifications', default: 'yes',
    options: [{ value: 'yes', label: 'Yes: the company decides who gets what; each person may only turn kinds down' }, { value: 'no', label: 'No: everyone gets what the company\'s rules send them' }],
    help: 'With No, the choices on My profile are hidden and earlier choices are not used.' },
  { key: 'notifyKeepDays', label: 'Keep notifications for how many days?', type: 'number', scope: 'company', group: 'rules', section: 'Notifications', default: 90, min: 7, max: 3650,
    help: 'Older notifications are removed, read or not.' },
  { key: 'urduScreens', label: 'May timekeepers read their screens in Urdu?', type: 'select', scope: 'company', group: 'rules', section: 'Language', default: 'keepers',
    options: [{ value: 'keepers', label: 'Yes: the timekeeper\'s screens can be switched to Urdu, right to left' }, { value: 'english', label: 'No: every screen in English' }],
    help: 'Office screens, reports and Excel files are always in English. Each phone keeps its own pick.' },
  { key: 'wageSlipLanguage', label: 'Which language are the wage slips of workers printed in?', type: 'select', scope: 'company', group: 'rules', section: 'Payroll', default: 'both',
    options: [{ value: 'both', label: 'English and Urdu together' }, { value: 'choose', label: 'English or Urdu, picked each time they are printed' }, { value: 'en', label: 'English only' }] },
  { key: 'payslipLanguage', label: 'Which language are the payslips of staff printed in?', type: 'select', scope: 'company', group: 'rules', section: 'Payroll', default: 'both',
    options: [{ value: 'both', label: 'English and Urdu together' }, { value: 'choose', label: 'English or Urdu, picked each time they are printed' }, { value: 'en', label: 'English only' }] },
  { key: 'payMarking', label: 'How is paying people recorded, once a payroll is finalized?', type: 'select', scope: 'company', group: 'rules', section: 'Payroll', default: 'person',
    options: [{ value: 'person', label: 'Per person, with "All paid" for everybody at once' }, { value: 'run', label: 'The whole payroll at once, with one date' }],
    help: 'Per person keeps a record of who was paid and when; someone absent on pay day stays unpaid until they collect.' },
  { key: 'dashboardPlace', label: 'Where are the HR and management dashboards?', type: 'select', scope: 'company', group: 'rules', section: 'Home', default: 'home',
    options: [{ value: 'home', label: 'On Home, for the people whose work they are' }, { value: 'page', label: 'On their own Dashboard page in the menu; Home shows the site boards' }] },
  { key: 'showGettingReady', label: 'Show "Getting ready" on Home', type: 'boolean', scope: 'company', section: 'Home', default: true,
    help: 'The list of what a new company still needs before go-live: sites, timekeepers, users, employees, holidays, a backup.' },
  { key: 'offlineMode', label: 'May timekeepers enter attendance where there is no internet?', type: 'select', scope: 'company', group: 'rules', section: 'Attendance without internet', default: 'full',
    options: [
      { value: 'full', label: 'Yes: the phone keeps the open days, and marks are sent when the signal is back' },
      { value: 'typing', label: 'Only keep what was typed: internet is needed to open and send a day; marks typed on the phone are kept, also when the browser closes' },
      { value: 'online', label: 'No: internet is needed to open and send a day; typed marks last only while the page is open' },
    ],
    help: 'The three rules below count only with the first choice.' },
  { key: 'offlineDays', label: 'Which days does a timekeeper\'s phone keep ready for entering without internet?', type: 'select', scope: 'company', group: 'rules', section: 'Attendance without internet', default: 'open',
    options: [{ value: 'open', label: 'Today and every earlier day whose time to submit has not passed' }, { value: 'today', label: 'Today only' }, { value: 'week', label: 'The last 7 days' }],
    help: 'For each site where the person may enter attendance. A day past its time follows the rule on late sheets when it arrives.' },
  { key: 'offlineClash', label: 'Marks from a phone arrive, and someone else has changed the same person on that day since. What happens?', type: 'select', scope: 'company', group: 'rules', section: 'Attendance without internet', default: 'correction',
    options: [{ value: 'correction', label: 'The other change stays; the phone\'s marks become a correction request for HR' }, { value: 'latest', label: 'The phone\'s marks replace it; the log keeps both' }, { value: 'other', label: 'The other change stays; the phone\'s marks are dropped and the timekeeper is told' }],
    help: 'Marks for a day that is locked by then always become a correction request.' },
  { key: 'offlineSignIn', label: 'A timekeeper\'s sign-in ends while the phone has no internet. May they go on entering?', type: 'select', scope: 'company', group: 'rules', section: 'Attendance without internet', default: 'yes',
    options: [{ value: 'yes', label: 'Yes; the marks are sent after they sign in again' }, { value: 'no', label: 'No; they must sign in again first. Marks already made still wait' }],
    help: 'Only the same person can send marks made on their sign-in.' },
];

export const settingDef = (key: string) => SETTINGS.find((s) => s.key === key);
export const PLATFORM_ASSIGNED_SETTINGS = SETTINGS.filter((s) => s.scope === 'platform');
export const COMPANY_SETTINGS = SETTINGS.filter((s) => s.scope === 'company');
export const SYSTEM_SETTINGS = SETTINGS.filter((s) => s.scope === 'system');
/** Sections in registry order, for the settings screens. */
export const settingSections = (defs: SettingDef[]) => [...new Set(defs.map((d) => d.section ?? 'General'))].map((section) => ({ section, keys: defs.filter((d) => (d.section ?? 'General') === section).map((d) => d.key) }));
export const isBusinessRule = (key: string) => settingDef(key)?.group === 'rules';
