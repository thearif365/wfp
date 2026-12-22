/**
 * Writes docs/urdu-words.md: every English sentence of the timekeeper screens beside its Urdu, for an Urdu reader to check.
 * Run: pnpm --filter @wfp/web words. Places where a name or number goes in are shown as {1}, {2}.
 * The reader writes a better wording in the last column; a developer then changes it in the file named under each heading.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_STATUSES, MODULES, NAV_GROUPS, NOTIFICATION_KINDS, notificationText, type ModulePage } from '@wfp/shared';
import { WORDS } from '../src/lib/register-words';
import { CORRECTION_WORDS, OVERTIME_WORDS, SHEET_WORDS, countWords, markWords, monthName, pendingWords, weekdayOf } from '../src/lib/attendance';
import { HOME_WORDS, LIST_WORDS, LOGIN_WORDS, MENU_UR, NOTE_WORDS, SHELL_WORDS, UI_WORDS } from '../src/lib/words';
import { MEDICAL_STATE, MEDICAL_WORDS } from '../src/lib/medical';
import { LINE_UR, SLIP, SLIP_STAFF } from '../src/lib/slip-words';

type Row = [key: string, en: string, ur: string];
const sections: { title: string; file: string; rows: Row[] }[] = [];

/** {1}, {2} … for what a sentence is given; an object gives {limit} for any of its parts. */
const holder = (i: number) => `{${i + 1}}`;
const asObject = new Proxy({}, { get: (_t, k) => (typeof k === 'string' ? `{${k}}` : undefined) });
function said(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v !== 'function') return '';
  const f = v as (...a: unknown[]) => unknown;
  const tries: unknown[][] = [Array.from({ length: Math.max(f.length, 1) }, (_, i) => holder(i)), [asObject], [1]];
  for (const args of tries) {
    try { const r = f(...args); if (typeof r === 'string' && !r.includes('undefined')) return r; } catch { /* try the next way */ }
  }
  return '';
}
/** Walks the English words and finds the same place in the Urdu ones. */
function walk(en: unknown, ur: unknown, path: string, rows: Row[]) {
  if (Array.isArray(en)) { en.forEach((x, i) => walk(x, (ur as unknown[])[i], `${path}.${i + 1}`, rows)); return; }
  if (en && typeof en === 'object') { for (const k of Object.keys(en)) walk((en as Record<string, unknown>)[k], (ur as Record<string, unknown>)[k], path ? `${path}.${k}` : k, rows); return; }
  const e = said(en), u = said(ur);
  if (e || u) rows.push([path, e, u]);
}
const add = (title: string, file: string, en: unknown, ur: unknown) => { const rows: Row[] = []; walk(en, ur, '', rows); sections.push({ title, file, rows }); };

const english = new Map<string, string>([...NAV_GROUPS.map((g) => [g.key, g.label] as const), ...MODULES.flatMap((m) => ('pages' in m ? (m.pages as readonly ModulePage[]) : []).map((p) => [p.path, p.label] as const))]);

add('Sign-in', 'apps/web/src/lib/words.ts (LOGIN_WORDS)', LOGIN_WORDS.en, LOGIN_WORDS.ur);
add('Menu, user menu, top bar', 'apps/web/src/lib/words.ts (SHELL_WORDS)', SHELL_WORDS.en, SHELL_WORDS.ur);
sections.push({ title: 'Menu pages and groups', file: 'apps/web/src/lib/words.ts (MENU_UR); the English names are in packages/shared/src/modules.ts', rows: Object.entries(MENU_UR).map(([k, u]): Row => [k, english.get(k) ?? '', u]) });
add('Home', 'apps/web/src/lib/words.ts (HOME_WORDS)', HOME_WORDS.en, HOME_WORDS.ur);
add('Daily Attendance (the register)', 'apps/web/src/lib/register-words.ts (WORDS)', WORDS.en, WORDS.ur);
add('Attendance History, Pending, Corrections', 'apps/web/src/lib/words.ts (LIST_WORDS)', LIST_WORDS.en, LIST_WORDS.ur);
add('Notifications page', 'apps/web/src/lib/words.ts (NOTE_WORDS)', NOTE_WORDS.en, NOTE_WORDS.ur);
add('Medical leave (the phone screen)', 'apps/web/src/lib/medical.ts (MEDICAL_WORDS)', MEDICAL_WORDS.en, MEDICAL_WORDS.ur);
add('Lists: filter, pages, print buttons', 'apps/web/src/lib/words.ts (UI_WORDS)', UI_WORDS.en, UI_WORDS.ur);

const states: Row[] = [
  ...Object.entries(SHEET_WORDS).map(([k, w]): Row => [`sheet.${k}`, w.text, w.ur]),
  ...Object.entries(CORRECTION_WORDS).map(([k, w]): Row => [`correction.${k}`, w.text, w.ur]),
  ...Object.entries(MEDICAL_STATE).map(([k, w]): Row => [`medical.${k}`, w.text, w.ur]),
  ...Object.entries(OVERTIME_WORDS).filter(([k]) => k !== 'none').map(([k, w]): Row => [`overtime.${k}`, w.text, w.ur]),
  ['counts', countWords({ present: 8, half: 1, absent: 2, paid_leave: 1, holiday: 1 }), countWords({ present: 8, half: 1, absent: 2, paid_leave: 1, holiday: 1 }, 'ur')],
  ['mark', markWords({ code: 'HD', name: 'Half day', nameUr: 'آدھا دن', hours: 4, overtime: 1, remarks: null }), markWords({ code: 'HD', name: 'Half day', nameUr: 'آدھا دن', hours: 4, overtime: 1, remarks: null }, 'ur')],
  ['notMarked', markWords(null), markWords(null, 'ur')],
  ...(['new', 'draft', 'reopened', 'waiting', 'people'] as const).map((s): Row => [`pending.${s}`, pendingWords({ state: s, people: 12, marked: 9 }), pendingWords({ state: s, people: 12, marked: 9 }, 'ur')]),
  ...Array.from({ length: 12 }, (_, i): Row => { const m = `2026-${String(i + 1).padStart(2, '0')}`; return [`month.${i + 1}`, monthName(m), monthName(m, 'ur')]; }),
  ...Array.from({ length: 7 }, (_, i): Row => { const d = `2026-12-${String(20 + i).padStart(2, '0')}`; return [`day.${i + 1}`, weekdayOf(d), weekdayOf(d, 'ur')]; }),
];
sections.push({ title: 'States, counts, months and days', file: 'apps/web/src/lib/attendance.ts', rows: states });
sections.push({ title: 'Wage slip and payslip (printed in English and Urdu together; payslip lines are only where the payslip differs)', file: 'apps/web/src/lib/slip-words.ts', rows: [
  ...Object.entries(SLIP).map(([k, [e, u]]): Row => [k, e, u]),
  ...Object.entries(SLIP_STAFF).filter(([k, w]) => w !== SLIP[k as keyof typeof SLIP]).map(([k, [e, u]]): Row => [`payslip.${k}`, e, u]),
  ...Object.entries(LINE_UR).map(([k, u]): Row => [`line.${k}`, k, u]),
] });
sections.push({ title: 'Attendance statuses (the starting list; each company can change them under Attendance Statuses)', file: 'packages/shared/src/attendance.ts (DEFAULT_STATUSES)', rows: DEFAULT_STATUSES.map((s): Row => [s.code, s.name, s.nameUr ?? '']) });

const sample = new Proxy({}, { get: (_t, k) => (k === 'category' ? 'labor' : k === 'date' ? '2026-12-22' : k === 'dates' ? ['2026-12-22'] : typeof k === 'string' ? `{${k}}` : undefined) }) as never;
sections.push({
  title: 'Notifications', file: 'packages/shared/src/notifications.ts (notificationText)',
  rows: NOTIFICATION_KINDS.flatMap((k): Row[] => {
    const en = notificationText(k.key, sample, 'en', (d) => d), ur = notificationText(k.key, sample, 'ur', (d) => d);
    return [[`${k.key} (title)`, en.title, ur.title], [`${k.key} (text)`, en.body, ur.body]];
  }),
});

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const total = sections.reduce((n, s) => n + s.rows.length, 0);
const out = [
  '# Urdu words of the timekeeper screens and the wage slip',
  '',
  'For an Urdu reader at the company to check. Each line gives the English, then the Urdu the program shows today.',
  'Where the Urdu is right, leave the last column empty. Where it could be better, write the better Urdu there.',
  '`{1}`, `{2}` and `{name}` stand for a name, a number or a date that the program fills in.',
  '',
  `This list is made from the program itself (\`pnpm --filter @wfp/web words\`): ${total} lines. Do not change it by hand; send the corrections back.`,
  '',
  ...sections.flatMap((s) => [
    `## ${s.title}`, '', `*${s.file}*`, '', '| | English | اردو | Better Urdu |', '|---|---|---|---|',
    ...s.rows.map(([k, e, u]) => `| ${cell(k)} | ${cell(e)} | <span dir="rtl">${cell(u)}</span> | |`), '',
  ]),
].join('\n');
const target = fileURLToPath(new URL('../../../docs/urdu-words.md', import.meta.url));
writeFileSync(target, out);
console.log(`docs/urdu-words.md: ${total} lines`);
