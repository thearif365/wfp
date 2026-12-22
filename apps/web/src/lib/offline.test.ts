import type { OfflinePack, PhoneSend, SendResult, Sheet, SheetPerson } from '@wfp/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetPerson, keepMarks, keepMe, keepPack, keptMe, keptSheet, mayEnterOffline, newId, outboxOf, refreshKept, reloadForTests, sendWaiting, tokenInfo, unsentCount, waitingFor, waitingPeople, withWaiting } from './offline';

const U = 'user-1';
const person = (id: string, entry: SheetPerson['entry'] = null): SheetPerson => ({ id, number: id, name: `Name ${id}`, designation: 'Mason', day: { kind: 'work' }, limits: { standard: 8, half: true, overtime: 4 }, entry });
const sheet = (people: SheetPerson[], more: Partial<Sheet> = {}): Sheet => ({
  id: 'd1', version: 1, today: '2026-12-22', date: '2026-12-22', category: 'labor', site: { id: 'S', code: 'S01', name: 'Canal Road', project: null },
  state: 'draft', approval: 'none', late: false, closed: null, submittedBy: null, submittedAt: null, approvedBy: null, lockedAt: null, reopened: false,
  deadline: '2026-12-22T23:59', pastDeadline: false, lateRule: 'allowed', lockRule: { when: 'submit' }, rounding: {}, mayApprove: false, needsOther: false, mayReopen: false, showWage: false, correct: 'no',
  statuses: [], people, ...more,
} as Sheet);
const P = (statusId: string, hours = 8) => ({ statusId, hours, overtime: 0, remarks: null });
const answer = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
const result: SendResult = { saved: 1, corrections: [], dropped: [], submitted: false, receivedAt: '2026-12-22T10:00:00Z' };

let sent: PhoneSend[] = [];
beforeEach(async () => {
  sent = [];
  // An empty phone for each test (sign-out keeps what waits, so first count it as sent).
  await reloadForTests();
  for (const w of outboxOf(U)) Object.assign(w, { state: 'sent' });
  await forgetPerson(U);
});
afterEach(() => vi.unstubAllGlobals());

describe('marks kept on the phone', () => {
  it('one waiting item per sheet; a line keeps what it was before the first mark', async () => {
    const s = sheet([person('a', { ...P('P'), overtimeStatus: 'none' }), person('b')]);
    await keepMarks(U, s, [{ employeeId: 'a', statusId: 'A', hours: 0, overtime: 0, remarks: null }], false);
    await keepMarks(U, withWaiting(U, s).sheet, [{ employeeId: 'a', statusId: 'H', hours: 4, overtime: 0, remarks: null }, { employeeId: 'b', statusId: 'P', hours: 8, overtime: 0, remarks: null }], true);
    const list = waitingFor(U, { siteId: 'S', date: '2026-12-22', category: 'labor' });
    expect(list).toHaveLength(1);
    expect(list[0]!.entries).toEqual({ a: { employeeId: 'a', statusId: 'H', hours: 4, overtime: 0, remarks: null, was: P('P') }, b: { employeeId: 'b', statusId: 'P', hours: 8, overtime: 0, remarks: null, was: null } });
    expect(list[0]!.submit).toBe(true);
    const shown = withWaiting(U, s);
    expect(shown.sheet.people.map((p) => p.entry?.statusId)).toEqual(['H', 'P']);
    expect([...shown.waiting]).toEqual(['a', 'b']);
    expect(shown.submitted).toBe(true);
    expect(waitingFor('user-2', { siteId: 'S', date: '2026-12-22', category: 'labor' })).toEqual([]);
  });

  it('sent once, it never changes: later marks go into a new item that starts from it', async () => {
    const s = sheet([person('a')]);
    await keepMarks(U, s, [{ employeeId: 'a', statusId: 'P', hours: 8, overtime: 0, remarks: null }], false);
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await sendWaiting(U)).toBe(0);
    const [first] = outboxOf(U);
    expect(first).toMatchObject({ state: 'waiting', tries: 1 });
    await keepMarks(U, s, [{ employeeId: 'a', statusId: 'A', hours: 0, overtime: 0, remarks: null }], false);
    const list = outboxOf(U);
    expect(list).toHaveLength(2);
    expect(list[0]!.entries.a!.statusId).toBe('P');
    expect(list[1]!.entries.a!.was).toEqual(P('P'));
  });

  it('sent in order; an answer is kept, a refusal too, and no connection or a lost sign-in waits', async () => {
    const s = sheet([person('a')]), t = sheet([person('a')], { date: '2026-12-21' });
    await keepMarks(U, s, [{ employeeId: 'a', statusId: 'P', hours: 8, overtime: 0, remarks: null }], true);
    await keepMarks(U, t, [{ employeeId: 'a', statusId: 'P', hours: 8, overtime: 0, remarks: null }], false);
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as PhoneSend;
      sent.push(body);
      return body.date === '2026-12-22' ? answer({ data: { result, sheet: s } }, 201) : answer({ error: { code: 'sheet_closed', message: 'This site is switched off.', details: { reason: 'siteOff' } } }, 400);
    });
    expect(await sendWaiting(U)).toBe(1);
    expect(sent.map((x) => [x.date, x.submit, x.entries[0]!.was])).toEqual([['2026-12-22', true, null], ['2026-12-21', false, null]]);
    expect(sent[0]!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const [a, b] = outboxOf(U);
    expect(a).toMatchObject({ state: 'sent', result, seen: true });
    expect(b).toMatchObject({ state: 'problem', problem: { code: 'sheet_closed', reason: 'siteOff' } });

    await keepMarks(U, s, [{ employeeId: 'a', statusId: 'A', hours: 0, overtime: 0, remarks: null }], false);
    vi.stubGlobal('fetch', () => answer({ error: { code: 'signed_out', message: 'Please sign in again.' } }, 401));
    await sendWaiting(U);
    expect(outboxOf(U).at(-1)).toMatchObject({ state: 'waiting', tries: 1 });
  });

  it('survives the app closing: read again, a send on its way is sent again with the same id', async () => {
    await keepMarks(U, sheet([person('a')]), [{ employeeId: 'a', statusId: 'P', hours: 8, overtime: 0, remarks: null }], false);
    const id = outboxOf(U)[0]!.id;
    Object.assign(outboxOf(U)[0]!, { state: 'sending' });
    await reloadForTests();
    expect(outboxOf(U)).toHaveLength(1);
    expect(outboxOf(U)[0]!).toMatchObject({ id, state: 'waiting' });
  });
});

describe('the kept sheets and the person', () => {
  const pack = (sheets: Sheet[]): OfflinePack => ({ madeAt: '2026-12-22T08:00:00Z', today: '2026-12-22', timezone: 'Asia/Karachi', userId: U, afterSignIn: true, sites: [], sheets });
  it('a sheet from the server replaces the kept copy, without wages', async () => {
    await keepPack(pack([sheet([person('a')])]));
    await refreshKept(U, sheet([{ ...person('a', { ...P('P'), overtimeStatus: 'none' }), wage: 1500 }], { version: 2, showWage: true }));
    const k = keptSheet(U, 'S', '2026-12-22', 'labor')!;
    expect(k).toMatchObject({ version: 2, showWage: false });
    expect('wage' in k.people[0]!).toBe(false);
  });

  it('sign-out removes the person and the sheets; marks that wait stay until they are sent', async () => {
    await keepPack(pack([sheet([person('a')])]));
    await keepMe({ user: { id: U } } as never);
    await keepMarks(U, sheet([person('a')]), [{ employeeId: 'a', statusId: 'P', hours: 8, overtime: 0, remarks: null }], false);
    expect(await forgetPerson(U)).toBe(1);
    expect(keptSheet(U, 'S', '2026-12-22', 'labor')).toBeUndefined();
    expect(await keptMe(U)).toBeUndefined();
    expect(outboxOf(U)).toHaveLength(1);
  });

  it('says whose marks wait, and how many sheets, by person', async () => {
    await keepMarks(U, sheet([person('a')]), [{ employeeId: 'a', statusId: 'P', hours: 8, overtime: 0, remarks: null }], false, 'Ali Raza');
    await keepMarks(U, sheet([person('a')], { date: '2026-12-21' }), [{ employeeId: 'a', statusId: 'P', hours: 8, overtime: 0, remarks: null }], false, 'Ali Raza');
    await keepMarks('user-2', sheet([person('a')]), [{ employeeId: 'a', statusId: 'A', hours: 0, overtime: 0, remarks: null }], false, 'Bilal Khan');
    expect(unsentCount(U)).toBe(2);
    expect(waitingPeople()).toEqual([{ user: U, name: 'Ali Raza' }, { user: 'user-2', name: 'Bilal Khan' }]);
    expect(waitingPeople(U)).toEqual([{ user: 'user-2', name: 'Bilal Khan' }]);
    for (const w of outboxOf('user-2')) Object.assign(w, { state: 'sent' });
    expect(waitingPeople(U)).toEqual([]);
    for (const w of outboxOf(U)) Object.assign(w, { state: 'sent' });
    expect(unsentCount(U)).toBe(0);
  });

  it('entering without a signal after the sign-in ended follows the company rule', () => {
    const now = 1_800_000_000_000;
    const token = (exp: number) => `x.${btoa(JSON.stringify({ sub: U, exp })).replace(/=+$/, '')}.y`;
    const ended = token(now / 1000 - 60), valid = token(now / 1000 + 3600);
    expect(mayEnterOffline({ afterSignIn: true }, ended, now)).toBe(true);
    expect(mayEnterOffline({ afterSignIn: false }, valid, now)).toBe(true);
    expect(mayEnterOffline({ afterSignIn: false }, ended, now)).toBe(false);
    expect(mayEnterOffline({ afterSignIn: false }, null, now)).toBe(false);
    expect(mayEnterOffline(undefined, null, now)).toBe(true);
  });

  it('reads the person and the end of a sign-in token', () => {
    const t = `x.${btoa(JSON.stringify({ sub: U, exp: 1_800_000_000 })).replace(/=+$/, '')}.y`;
    expect(tokenInfo(t)).toEqual({ user: U, ends: 1_800_000_000_000 });
    expect(tokenInfo('nonsense')).toBeNull();
    expect(new Set(Array.from({ length: 50 }, newId)).size).toBe(50);
  });
});
