import type { Sheet, SheetPerson } from '@wfp/shared';
import { describe, expect, it } from 'vitest';
import { changed, keepUnsaved, lineProblem, marksOf, readUnsaved, stepOvertime, toSend, totals, withStatus, WORDS } from './register';

const st = (id: string, meaning: string) => ({ id, code: id, name: id, nameUr: null, meaning }) as Sheet['statuses'][number];
const [P, HD, A] = [st('P', 'present'), st('HD', 'half'), st('A', 'absent')];
const limits = { standard: 8, half: true, overtime: 4 };
const person = (id: string, entry: SheetPerson['entry'] = null): SheetPerson => ({ id, number: id, name: id, designation: 'Mason', day: { kind: 'work' }, limits, entry });
const sheet = { statuses: [P, HD, A], people: [person('a', { statusId: 'P', hours: 8, overtime: 1.5, overtimeStatus: 'none', remarks: null }), person('b')] } as unknown as Sheet;
const empty = { statusId: '', hours: '', overtime: '', remarks: '' };

describe('a line of the register', () => {
  it('a status brings its usual hours, and takes the overtime of someone who was not at work', () => {
    const present = withStatus(empty, P!, limits);
    expect(present.hours).toBe('8');
    expect(withStatus({ ...present, overtime: '2' }, HD!, limits)).toMatchObject({ hours: '4', overtime: '2' });
    expect(withStatus({ ...present, overtime: '2' }, A!, limits)).toMatchObject({ statusId: 'A', hours: '', overtime: '' });
    expect(withStatus({ ...present, overtime: '2' }, P!, { ...limits, overtime: 0 }).overtime).toBe('');
  });
  it('plus and minus stay within the rule', () => {
    const at = (overtime: string, by: number) => stepOvertime({ ...empty, overtime }, by, limits).overtime;
    expect([at('', 1), at('1.5', 1), at('3.5', 1), at('0.5', -1), at('', -1), at('x', 1)]).toEqual(['1', '2.5', '4', '', '', '1']);
  });
  it('says what is wrong, in both languages', () => {
    const of = (m: object) => lineProblem({ ...empty, statusId: 'P', hours: '8', ...m }, sheet.people[0]!, sheet.statuses);
    expect([of({}), of({ overtime: '5' }), of({ hours: 'x' }), of({ overtime: '1.234' }), of({ overtime: '1,5' }), of({ statusId: '' })]).toEqual([null, 'tooMuchOvertime', 'notNumber', 'notNumber', null, null]);
    for (const lang of ['en', 'ur'] as const) for (const say of Object.values(WORDS[lang].problem)) expect(say(limits).length).toBeGreaterThan(5);
    expect(Object.values(WORDS.ur.problem).every((say) => /[\u0600-\u06ff]/.test(say(limits)))).toBe(true);
  });
  it('finds only what really changed, and counts', () => {
    const m = marksOf(sheet);
    expect(changed(sheet, { ...m, a: { ...m.a!, overtime: '1.50', remarks: ' ' } })).toEqual([]);
    const next = { ...m, b: withStatus(m.b!, A!, limits) };
    expect(changed(sheet, next).map((p) => p.id)).toEqual(['b']);
    expect(toSend(changed(sheet, next), next)).toEqual([{ employeeId: 'b', statusId: 'A', hours: 0, overtime: 0, remarks: null }]);
    expect(totals(sheet, m)).toMatchObject({ missing: 1, overtime: 1.5 });
    expect(totals(sheet, next).by.map((x) => [x.status.id, x.count])).toEqual([['P', 1], ['A', 1]]);
  });
  it('unsaved marks belong to one person, site, day and category', () => {
    const k = { user: 'u', siteId: 's', date: '2026-12-20', category: 'labor' };
    keepUnsaved({ ...k, version: 3, marks: {} });
    expect(readUnsaved(k)?.version).toBe(3);
    expect(readUnsaved({ ...k, user: 'someone else' })).toBeUndefined();
    keepUnsaved(k);
    expect(readUnsaved(k)).toBeUndefined();
  });
});
