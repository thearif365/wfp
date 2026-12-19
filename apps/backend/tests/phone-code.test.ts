import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db/prisma';
import { exportCompany } from '../src/modules/backups/backups.service';
import { codeAt, decrypt, encrypt, matchCode, newRecoveryCodes, setupLink, stepOf } from '../src/services/phone-code';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';
import { apiRoutes, key as routeKey, PUBLIC } from './routes';

const app = createApp();
const PW = 'Ab1#xy-long';
let A: Awaited<ReturnType<typeof makeCompany>>;

const login = (loginId: string, code?: string, password = PW) => request(app).post('/api/v1/auth/login').send({ loginId, password, code });
const post = (auth: string, path: string, body: object = {}) => request(app).post(`/api/v1${path}`).set('Authorization', auth).send(body);
const me = async (auth: string) => (await request(app).get('/api/v1/auth/me').set('Authorization', auth)).body.data;
const row = (loginId: string) => admin.user.findUniqueOrThrow({ where: { loginId } });
/** The authenticator app: base32 key → code. `shift` = steps from now. */
const unbase32 = (s: string) => { const b = [...s].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join(''); return Buffer.from(b.match(/.{8}/g)!.map((x) => parseInt(x, 2))); };
const phone = (key: string, shift = 0) => codeAt(unbase32(key), stepOf(Date.now()) + shift);
/** Forgets which codes were used, so a test need not wait 30 seconds for the next one. */
const nextCode = (loginId: string) => admin.user.update({ where: { loginId }, data: { totpLastStep: 0, failedLogins: 0, lockedUntil: null } });

/** A fresh user with the phone code on. */
async function withPhone(loginId: string, role = 'user') {
  await makeUser(loginId, PW, role, role === 'platform_owner' ? null : A.company.id);
  const auth = await signIn(app, loginId, PW);
  const { key } = (await post(auth, '/auth/me/phone-code/start', { password: PW })).body.data;
  const on = (await post(auth, '/auth/me/phone-code/confirm', { code: phone(key) })).body.data;
  await nextCode(loginId);
  return { key, old: auth, auth: `Bearer ${on.token}`, codes: on.recoveryCodes as string[] };
}

beforeAll(async () => {
  A = await makeCompany('T_PHONE', ['projects']);
  await makeUser('t_ph_boss', PW, 'company_owner', A.company.id);
});
beforeEach(() => admin.companySetting.deleteMany({ where: { tenantId: A.company.id } }));
afterAll(async () => {
  await dropCompany('T_PHONE');
  await dropCompany('T_PHONE2');
  await admin.user.deleteMany({ where: { loginId: 't_ph_platform' } });
  await prisma.$disconnect();
  await admin.$disconnect();
});

describe('codes', () => {
  it('match the published examples of RFC 6238', () => {
    const secret = Buffer.from('12345678901234567890');
    for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [20000000000, '353130']] as const) {
      expect(codeAt(secret, stepOf(seconds * 1000))).toBe(code);
    }
  });
  it('allow a clock 30 seconds off, not more, and never the same code again', () => {
    const s = Buffer.from('12345678901234567890'); const now = 1_800_000_000_000; const step = stepOf(now);
    for (const d of [-1, 0, 1]) expect(matchCode(s, codeAt(s, step + d), 0, now)).toBe(step + d);
    for (const d of [-2, 2]) expect(matchCode(s, codeAt(s, step + d), 0, now)).toBeNull();
    expect(matchCode(s, codeAt(s, step), step, now)).toBeNull();
  });
  it('secrets open only for their own user', () => {
    const kept = encrypt(Buffer.from('secret'), 'user-1');
    expect(decrypt(kept, 'user-1')?.toString()).toBe('secret');
    expect(decrypt(kept, 'user-2')).toBeNull();
    expect(decrypt('junk', 'user-1')).toBeNull();
  });
  it('the link and the recovery codes are well formed', () => {
    expect(setupLink(Buffer.from('12345678901234567890'), 'A & B', 'ali')).toBe('otpauth://totp/A%20%26%20B:ali?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=A%20%26%20B');
    const { codes, hashes } = newRecoveryCodes();
    expect(new Set(codes).size).toBe(8);
    for (const c of codes) expect(c).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(hashes).not.toContain(codes[0]);
  });
});

describe('switching on and signing in', () => {
  it('asks for the password first, and changes nothing until a code confirms it', async () => {
    await makeUser('t_ph_new', PW, 'user', A.company.id);
    const auth = await signIn(app, 't_ph_new', PW);
    expect((await post(auth, '/auth/me/phone-code/start', { password: 'wrong' })).status).toBe(400);
    expect((await post(auth, '/auth/me/phone-code/confirm', { code: '123456' })).status).toBe(400);
    const start = (await post(auth, '/auth/me/phone-code/start', { password: PW })).body.data;
    expect(start.link).toContain(`secret=${start.key}`);
    expect((await login('t_ph_new')).body.data.token).toBeTruthy(); // still off
    const wrong = phone(start.key, 5);
    expect((await post(auth, '/auth/me/phone-code/confirm', { code: wrong })).status).toBe(400);
    expect((await me(auth)).phoneCode).toEqual({ on: false, required: false, recoveryLeft: 0 });
  });

  it('then needs the code; other devices are signed out', async () => {
    const u = await withPhone('t_ph_a');
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', u.old)).status).toBe(401);
    expect((await me(u.auth)).phoneCode).toEqual({ on: true, required: false, recoveryLeft: 8 });

    const ask = await login('t_ph_a');
    expect(ask.status).toBe(200);
    expect(ask.body.data).toEqual({ phoneCode: true });
    expect((await login('t_ph_a', phone(u.key), 'wrong')).body.error.code).toBe('wrong_login');
    const ok = await login('t_ph_a', phone(u.key).replace(/^(...)/, '$1 ')); // typed with a space
    expect(ok.body.data.token).toBeTruthy();
    const again = await login('t_ph_a', phone(u.key));
    expect([again.status, again.body.error.code]).toEqual([401, 'wrong_code']); // used already
  });

  it('two sign-ins with one code at the same moment: only one gets in', async () => {
    const u = await withPhone('t_ph_twice');
    const res = await Promise.all([1, 2, 3].map(() => login('t_ph_twice', phone(u.key))));
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it('wrong codes lock the account, also when sent together, and the right password does not reset the count', async () => {
    const u = await withPhone('t_ph_lock');
    for (let i = 0; i < 2; i++) { await login('t_ph_lock', 'AAAA-AAAA-AAAA'); await login('t_ph_lock'); }
    await Promise.all([1, 2, 3].map(() => login('t_ph_lock', 'AAAA-AAAA-AAAA')));
    expect((await login('t_ph_lock', phone(u.key))).status).toBe(423);
  });

  it('a recovery code signs in once, however it is typed', async () => {
    const u = await withPhone('t_ph_rec');
    const typed = u.codes[0]!.toLowerCase().replace(/-/g, ' ');
    const ok = await login('t_ph_rec', typed);
    expect((await me(`Bearer ${ok.body.data.token}`)).phoneCode.recoveryLeft).toBe(7);
    expect((await login('t_ph_rec', typed)).status).toBe(401);
  });

  it('says what to do when codes cannot be read any more; a recovery code still works', async () => {
    const u = await withPhone('t_ph_key');
    await admin.user.update({ where: { loginId: 't_ph_key' }, data: { totpSecret: encrypt(Buffer.from('x'), 'someone-else') } });
    const res = await login('t_ph_key', '123456');
    expect([res.status, res.body.error.code]).toEqual([409, 'code_unreadable']);
    expect((await login('t_ph_key', u.codes[0])).status).toBe(200);
  });
});

describe('looking after it', () => {
  it('new recovery codes and switching off need the password and a code; a wrong one never signs out', async () => {
    const u = await withPhone('t_ph_own');
    expect((await post(u.auth, '/auth/me/phone-code/start', { password: PW })).status).toBe(400);
    expect((await post(u.auth, '/auth/me/phone-code/recovery', { password: 'wrong', code: phone(u.key) })).status).toBe(400);
    expect((await post(u.auth, '/auth/me/phone-code/off', { password: PW, code: 'AAAA-AAAA-AAAA' })).status).toBe(400);
    const fresh = (await post(u.auth, '/auth/me/phone-code/recovery', { password: PW, code: phone(u.key) })).body.data.recoveryCodes;
    expect(fresh).toHaveLength(8);
    expect((await login('t_ph_own', u.codes[0])).status).toBe(401); // the old ones stopped
    expect((await post(u.auth, '/auth/me/phone-code/off', { password: PW, code: fresh[0] })).status).toBe(200);
    expect((await login('t_ph_own')).body.data.token).toBeTruthy();
    const r = await row('t_ph_own');
    expect([r.totpSecret, r.totpPending, r.totpEnabledAt, r.recoveryCodes]).toEqual([null, null, null, []]);
  });

  it('guessing on your own page locks too', async () => {
    const u = await withPhone('t_ph_guess');
    for (let i = 0; i < 5; i++) await post(u.auth, '/auth/me/phone-code/off', { password: PW, code: 'AAAA-AAAA-AAAA' });
    expect((await post(u.auth, '/auth/me/phone-code/off', { password: PW, code: phone(u.key) })).status).toBe(423);
  });

  it('a Super Administrator switches it off for someone who lost the phone, never for themselves or another company', async () => {
    const u = await withPhone('t_ph_lost');
    const id = (await row('t_ph_lost')).id;
    const boss = await signIn(app, 't_ph_boss', PW);
    const list = (await request(app).get('/api/v1/users?q=t_ph_lost').set('Authorization', boss)).body.data;
    expect(list[0].phoneCode).toBe(true);
    expect(JSON.stringify(list)).not.toMatch(/totp|recoveryCodes|passwordHash/);

    const B = await makeCompany('T_PHONE2');
    await makeUser('t_ph_other', PW, 'company_owner', B.company.id);
    expect((await post(await signIn(app, 't_ph_other', PW), `/users/${id}/phone-code/off`)).status).toBe(404);
    expect((await post(u.auth, `/users/${id}/phone-code/off`)).status).toBe(403);
    expect((await post(boss, `/users/${(await row('t_ph_boss')).id}/phone-code/off`)).status).toBe(400);

    expect((await post(boss, `/users/${id}/phone-code/off`)).status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', u.auth)).status).toBe(401);
    expect((await login('t_ph_lost')).body.data.token).toBeTruthy();
    expect((await post(boss, `/users/${id}/phone-code/off`)).status).toBe(400); // already off
  });

  it('the platform owner can use one, and resets an administrator\'s password with or without the phone code', async () => {
    const p = await withPhone('t_ph_platform', 'platform_owner');
    expect((await login('t_ph_platform')).body.data).toEqual({ phoneCode: true });
    const reset = (phoneCodeOff?: boolean) => request(app).put(`/api/v1/platform/companies/${A.company.id}/owner-password`).set('Authorization', p.auth).send({ password: PW, phoneCodeOff });
    const { loginId } = (await reset()).body.data;
    const role = await row(loginId);
    await admin.user.update({ where: { id: role.id }, data: { totpEnabledAt: new Date(), totpSecret: 'x' } });
    await reset();
    expect((await row(loginId)).totpEnabledAt).not.toBeNull();
    await reset(true);
    expect((await row(loginId)).totpEnabledAt).toBeNull();
  });

  it('secrets and codes are in no log and no backup', async () => {
    const u = await withPhone('t_ph_priv');
    const r = await row('t_ph_priv');
    const logs = JSON.stringify(await admin.auditLog.findMany({ where: { tenantId: A.company.id } }));
    expect(logs).toContain('phone_code_on');
    const copy = JSON.stringify(await admin.$transaction((tx) => exportCompany(tx, A.company.id, 'manual')));
    for (const s of [u.key, r.totpSecret!, ...u.codes, ...r.recoveryCodes]) { expect(logs).not.toContain(s); expect(copy).not.toContain(s); }
  });
});

describe('the company setting', () => {
  const rule = (value: string) => admin.companySetting.create({ data: { tenantId: A.company.id, key: 'phoneCode', value } });
  const works = async (auth: string) => (await request(app).get('/api/v1/company').set('Authorization', auth)).body.error?.code !== 'phone_code_setup';

  it('each person decides (default): nobody is held up', async () => {
    await makeUser('t_ph_set', PW, 'user', A.company.id);
    expect(await works(await signIn(app, 't_ph_set', PW))).toBe(true);
    expect(await works(await signIn(app, 't_ph_boss', PW))).toBe(true);
  });

  it('required for Super Administrators: only they must set it up', async () => {
    await rule('owners');
    const boss = await signIn(app, 't_ph_boss', PW);
    expect(await works(boss)).toBe(false);
    expect((await me(boss)).phoneCode).toMatchObject({ on: false, required: true });
    expect(await works(await signIn(app, 't_ph_set', PW))).toBe(true);
  });

  it('required for everyone: nothing opens until it is set up, then everything does', async () => {
    await rule('everyone');
    await makeUser('t_ph_set', PW, 'user', A.company.id);
    const auth = await signIn(app, 't_ph_set', PW);
    const open: string[] = [];
    for (const r of apiRoutes(app).filter((x) => !PUBLIC.has(routeKey(x)) && !x.path.startsWith('/api/v1/auth/'))) {
      const go = (request(app) as unknown as Record<string, (p: string) => request.Test>)[r.method](r.path.replace(/:[A-Za-z]+/g, A.company.id));
      const res = await go.set('Authorization', auth);
      if (res.status !== 403 || res.body.error?.code !== 'phone_code_setup') open.push(`${routeKey(r)} → ${res.status}`);
    }
    expect(open).toEqual([]);
    const { key } = (await post(auth, '/auth/me/phone-code/start', { password: PW })).body.data;
    const { token } = (await post(auth, '/auth/me/phone-code/confirm', { code: phone(key) })).body.data;
    expect(await works(`Bearer ${token}`)).toBe(true);
  });

  it('refuses any other value', async () => {
    const boss = await signIn(app, 't_ph_boss', PW);
    const res = await request(app).put('/api/v1/company').set('Authorization', boss).send({ name: 'Test', settings: { phoneCode: 'sometimes' } });
    expect(res.status).toBe(400);
    const ok = await request(app).put('/api/v1/company').set('Authorization', boss).send({ name: 'Test', settings: { phoneCode: 'everyone' } });
    expect(ok.status).toBe(200);
    expect(await works(boss)).toBe(false);
  });
});
