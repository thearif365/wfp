import request from 'supertest';
import { normalizeMobile, pinProblem } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

/**
 * PIN sign-in for timekeepers (company rule keeperSignIn): a mobile number and a 6-digit PIN set by the Super Administrator,
 * then the same steps as a password: lock after wrong tries, switched-off accounts, suspended companies, the phone code.
 */
const app = createApp();
const PW = 'Pin#12345';
const api = '/api/v1';
let A: Awaited<ReturnType<typeof makeCompany>>, B: Awaited<ReturnType<typeof makeCompany>>;
let boss = '', bossB = '', keeperId = '', ownerId = '', otherId = '';
const as = (auth: string) => ({
  get: (p: string) => request(app).get(api + p).set('Authorization', auth),
  put: (p: string, b: object) => request(app).put(api + p).set('Authorization', auth).send(b),
  del: (p: string) => request(app).delete(api + p).set('Authorization', auth),
});
const pinLogin = (mobile: string, pin: string, code?: string) => request(app).post(`${api}/auth/login`).send({ mobile, pin, ...(code ? { code } : {}) });
const rule = (auth: string, name: string, keeperSignIn: string) => as(auth).put('/company', { name, settings: { keeperSignIn } });

beforeAll(async () => {
  A = await makeCompany('T_PIN_A');
  B = await makeCompany('T_PIN_B');
  ownerId = (await makeUser('t_pin_boss', PW, 'company_owner', A.company.id)).id;
  keeperId = (await makeUser('t_pin_keeper', PW, 'user', A.company.id)).id;
  await makeUser('t_pin_bossb', PW, 'company_owner', B.company.id);
  otherId = (await makeUser('t_pin_other', PW, 'user', B.company.id)).id;
  [boss, bossB] = await Promise.all([signIn(app, 't_pin_boss', PW), signIn(app, 't_pin_bossb', PW)]);
});
afterAll(async () => {
  await dropCompany('T_PIN_A');
  await dropCompany('T_PIN_B');
  await admin.$disconnect();
});

describe('mobile numbers and PINs', () => {
  it('a mobile number is written one way; a PIN is 6 digits and not too easy', () => {
    expect(['0300 1234567', '+92 300 1234567', '0092-300-1234567', '03001234567'].map(normalizeMobile)).toEqual(Array(4).fill('03001234567'));
    expect([normalizeMobile('12345'), normalizeMobile('0300-ABC'), normalizeMobile('')]).toEqual([null, null, null]);
    expect(pinProblem('482916')).toBeNull();
    expect(pinProblem('12345')).toMatch(/exactly 6 digits/);
    expect(pinProblem('4829a6')).toMatch(/exactly 6 digits/);
    expect(pinProblem('777777')).toMatch(/same digit/);
    expect(pinProblem('123456')).toMatch(/run/);
    expect(pinProblem('654321')).toMatch(/run/);
  });
});

describe('PIN sign-in', () => {
  it('is off at first (User ID and password, like everybody): no PIN can be set', async () => {
    expect((await as(boss).get('/auth/me')).body.data.settings.keeperSignIn).toBe('password');
    const r = await as(boss).put(`/users/${keeperId}/pin`, { mobile: '0300 1112223', pin: '482916' });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/PIN sign-in is off/);
  });

  it('switched on, the Super Administrator gives a user a mobile number and a PIN; never a Super Administrator', async () => {
    expect((await rule(boss, 'Test T_PIN_A', 'pin')).status).toBe(200);
    expect((await as(boss).put(`/users/${ownerId}/pin`, { mobile: '0300 1112224', pin: '482916' })).status).toBe(400);
    expect((await as(boss).put(`/users/${keeperId}/pin`, { mobile: '12', pin: '482916' })).body.error.message).toMatch(/10 to 15 digits/);
    expect((await as(boss).put(`/users/${keeperId}/pin`, { mobile: '0300 1112223', pin: '111111' })).status).toBe(400);
    const ok = await as(boss).put(`/users/${keeperId}/pin`, { mobile: '+92 300 1112223', pin: '482916' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toEqual({ mobile: '03001112223', pin: true });
    const row = (await as(boss).get('/users')).body.data.find((u: { id: string }) => u.id === keeperId);
    expect(row).toMatchObject({ mobile: '03001112223', pin: true });
    expect(JSON.stringify(row)).not.toMatch(/argon2/);
    // Another company cannot set a PIN on this user, and cannot take the same number.
    expect((await as(bossB).put(`/users/${keeperId}/pin`, { mobile: '0300 9998887', pin: '482916' })).status).toBe(404);
    await rule(bossB, 'Test T_PIN_B', 'pin');
    const taken = await as(bossB).put(`/users/${otherId}/pin`, { mobile: '0300-1112223', pin: '529173' });
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('mobile_taken');
  });

  it('the user signs in with the mobile number written any way and the PIN; the log says so', async () => {
    const r = await pinLogin('0300 1112223', '482916');
    expect(r.status).toBe(200);
    const me = await request(app).get(`${api}/auth/me`).set('Authorization', `Bearer ${r.body.data.token}`);
    expect(me.body.data.user.loginId).toBe('t_pin_keeper');
    expect((await pinLogin('+923001112223', '482916')).status).toBe(200);
    const log = await admin.auditLog.findFirst({ where: { recordId: keeperId, action: 'login' }, orderBy: { createdAt: 'desc' } });
    expect(log?.after).toEqual({ with: 'pin' });
    // The password still works too.
    expect(await signIn(app, 't_pin_keeper', PW)).toMatch(/^Bearer /);
  });

  it('a wrong PIN or an unknown number says the same; wrong PINs lock the account like wrong passwords', async () => {
    const unknown = await pinLogin('0399 0000000', '482916');
    expect([unknown.status, unknown.body.error.code]).toEqual([401, 'wrong_pin']);
    for (let i = 0; i < 4; i++) expect((await pinLogin('03001112223', '000123')).body.error.code).toBe('wrong_pin');
    const fifth = await pinLogin('03001112223', '000123');
    expect(fifth.status).toBe(401);
    const locked = await pinLogin('03001112223', '482916');
    expect([locked.status, locked.body.error.code]).toEqual([423, 'locked']);
    // The lock is the account's: the password waits too.
    expect((await request(app).post(`${api}/auth/login`).send({ loginId: 't_pin_keeper', password: PW })).status).toBe(423);
    await admin.user.update({ where: { id: keeperId }, data: { lockedUntil: null, failedLogins: 0 } });
  });

  it('a new PIN signs the user out everywhere; the phone code still comes after the PIN', async () => {
    const old = `Bearer ${(await pinLogin('03001112223', '482916')).body.data.token}`;
    expect((await as(boss).put(`/users/${keeperId}/pin`, { mobile: '03001112223', pin: '529173' })).status).toBe(200);
    expect((await as(old).get('/auth/me')).status).toBe(401);
    expect((await pinLogin('03001112223', '482916')).status).toBe(401);
    await admin.user.update({ where: { id: keeperId }, data: { totpEnabledAt: new Date() } });
    expect((await pinLogin('03001112223', '529173')).body.data).toEqual({ phoneCode: true });
    await admin.user.update({ where: { id: keeperId }, data: { totpEnabledAt: null } });
  });

  it('a switched-off user, or a company that turned the rule off, cannot sign in with the PIN', async () => {
    await admin.user.update({ where: { id: keeperId }, data: { isActive: false } });
    expect((await pinLogin('03001112223', '529173')).body.error.code).toBe('inactive');
    await admin.user.update({ where: { id: keeperId }, data: { isActive: true } });
    await rule(boss, 'Test T_PIN_A', 'password');
    const off = await pinLogin('03001112223', '529173');
    expect([off.status, off.body.error.code]).toEqual([403, 'pin_off']);
    expect((await pinLogin('03001112223', '000123')).body.error.code).toBe('wrong_pin'); // a wrong PIN learns nothing
    await admin.user.update({ where: { id: keeperId }, data: { lockedUntil: null, failedLogins: 0 } });
    await rule(boss, 'Test T_PIN_A', 'pin');
    expect((await pinLogin('03001112223', '529173')).status).toBe(200);
  });

  it('taking the PIN away, or making the user a Super Administrator, ends PIN sign-in', async () => {
    expect((await as(boss).del(`/users/${keeperId}/pin`)).status).toBe(200);
    expect((await as(boss).del(`/users/${keeperId}/pin`)).status).toBe(400);
    expect((await pinLogin('03001112223', '529173')).status).toBe(401);
    expect((await as(boss).get('/users')).body.data.find((u: { id: string }) => u.id === keeperId)).toMatchObject({ mobile: null, pin: false });
    expect((await admin.auditLog.findFirst({ where: { recordId: keeperId, action: 'pin_off' } }))?.before).toEqual({ mobile: '03001112223' });

    await as(boss).put(`/users/${keeperId}/pin`, { mobile: '03001112223', pin: '529173' });
    const u = (await as(boss).get('/users')).body.data.find((x: { id: string }) => x.id === keeperId);
    expect((await as(boss).put(`/users/${keeperId}`, { loginId: u.loginId, name: u.name, role: 'company_owner', access: [] })).status).toBe(200);
    expect(await admin.user.findUniqueOrThrow({ where: { id: keeperId } })).toMatchObject({ mobile: null, pinHash: null });
  });
});
