import { permissionsFor } from '@wfp/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db/prisma';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

const app = createApp();
const PW = 'Ab1#xy-long';
let A: Awaited<ReturnType<typeof makeCompany>>;

beforeAll(async () => {
  A = await makeCompany('T_AUTH', ['leave', 'payroll']);
  await makeUser('t_auth_owner', PW, 'company_owner', A.company.id);
  const clerk = await makeUser('t_auth_clerk', PW, 'user', A.company.id);
  await admin.userSite.create({ data: { tenantId: A.company.id, userId: clerk.id, siteId: A.site.id, permissions: ['leave.edit', 'medical.view'] } });
  await makeUser('t_auth_lock', PW, 'company_owner', A.company.id);
});
afterAll(async () => {
  await dropCompany('T_AUTH');
  await prisma.$disconnect();
  await admin.$disconnect();
});

describe('sign-in', () => {
  it('signs in with the right User ID and password (User ID is not case-sensitive)', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ loginId: 'T_Auth_Owner', password: PW });
    expect(res.status).toBe(200);
    expect(res.body.data.token).toBeTruthy();
  });

  it('refuses a wrong password or unknown User ID with the same message', async () => {
    const a = await request(app).post('/api/v1/auth/login').send({ loginId: 't_auth_owner', password: 'wrong1' });
    const b = await request(app).post('/api/v1/auth/login').send({ loginId: 'nobody_here', password: 'wrong1' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it('locks the account after 5 wrong passwords', async () => {
    for (let i = 0; i < 5; i++) await request(app).post('/api/v1/auth/login').send({ loginId: 't_auth_lock', password: 'wrong1' });
    const res = await request(app).post('/api/v1/auth/login').send({ loginId: 't_auth_lock', password: PW });
    expect(res.status).toBe(423);
    expect(res.body.error.message).toMatch(/Try again in/);
  });

  it('follows the company\'s own sign-in settings', async () => {
    await makeUser('t_auth_lock2', PW, 'company_owner', A.company.id);
    await admin.companySetting.create({ data: { tenantId: A.company.id, key: 'lockoutAttempts', value: 3 } });
    await admin.companySetting.create({ data: { tenantId: A.company.id, key: 'passwordMinLength', value: 12 } });
    const auth = await signIn(app, 't_auth_lock2', PW);
    const short = await request(app).put('/api/v1/auth/me/password').set('Authorization', auth).send({ current: PW, next: 'elevenchars' });
    expect(short.status).toBe(400);
    expect(short.body.error.message).toMatch(/at least 12/);
    for (let i = 0; i < 3; i++) await request(app).post('/api/v1/auth/login').send({ loginId: 't_auth_lock2', password: 'wrong1' });
    expect((await request(app).post('/api/v1/auth/login').send({ loginId: 't_auth_lock2', password: PW })).status).toBe(423);
    await admin.companySetting.deleteMany({ where: { tenantId: A.company.id } });
  });

  it('refuses requests without a token', async () => {
    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', 'Bearer junk')).status).toBe(401);
  });
});

describe('me, theme, password, logout', () => {
  it('owner gets every site with all permissions of enabled modules', async () => {
    const auth = await signIn(app, 't_auth_owner', PW);
    const me = (await request(app).get('/api/v1/auth/me').set('Authorization', auth)).body.data;
    expect(me.company.code).toBe('T_AUTH');
    expect(me.sites[0].permissions).toEqual(permissionsFor(['projects', 'leave', 'payroll']));
    expect(me.theme.key).toBeTruthy();
  });

  it('a user gets only their sites, minus permissions of switched-off modules', async () => {
    const auth = await signIn(app, 't_auth_clerk', PW);
    const me = (await request(app).get('/api/v1/auth/me').set('Authorization', auth)).body.data;
    expect(me.sites).toHaveLength(1);
    expect(me.sites[0].permissions).toEqual(['leave.edit']); // medical leave is not enabled for this company
  });

  it('saves the chosen theme and applies it next time', async () => {
    const auth = await signIn(app, 't_auth_owner', PW);
    expect((await request(app).put('/api/v1/auth/me/theme').set('Authorization', auth).send({ themeKey: 'dark' })).status).toBe(200);
    const me = (await request(app).get('/api/v1/auth/me').set('Authorization', auth)).body.data;
    expect(me.theme.key).toBe('dark');
    expect((await request(app).put('/api/v1/auth/me/theme').set('Authorization', auth).send({ themeKey: 'nope' })).status).toBe(400);
  });

  it('saves the screen size (Normal, Compact or Large) for that user only', async () => {
    const auth = await signIn(app, 't_auth_owner', PW);
    const clerk = await signIn(app, 't_auth_clerk', PW);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', auth)).body.data.user.screenSize).toBe('normal');
    const res = await request(app).put('/api/v1/auth/me/screen-size').set('Authorization', auth).send({ screenSize: 'large' });
    expect(res.status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', auth)).body.data.user.screenSize).toBe('large');
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', clerk)).body.data.user.screenSize).toBe('normal');
    const bad = await request(app).put('/api/v1/auth/me/screen-size').set('Authorization', auth).send({ screenSize: 'huge' });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).toMatch(/Normal, Compact or Large/);
    await request(app).put('/api/v1/auth/me/screen-size').set('Authorization', auth).send({ screenSize: 'normal' });
  });

  it('saves favourite menu pages in order, for that user only', async () => {
    const auth = await signIn(app, 't_auth_clerk', PW);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', auth)).body.data.user.favorites).toEqual([]);
    const res = await request(app).put('/api/v1/auth/me/favorites').set('Authorization', auth).send({ paths: ['/leave', '/payroll/labor', '/leave'] });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(['/leave', '/payroll/labor']);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', auth)).body.data.user.favorites).toEqual(['/leave', '/payroll/labor']);
    const owner = await signIn(app, 't_auth_owner', PW);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', owner)).body.data.user.favorites).toEqual([]);
    expect((await request(app).put('/api/v1/auth/me/favorites').set('Authorization', auth).send({ paths: ['https://evil.example'] })).status).toBe(400);
    expect((await request(app).put('/api/v1/auth/me/favorites').send({ paths: [] })).status).toBe(401);
  });

  it('saves the items picked for the Create menu', async () => {
    const auth = await signIn(app, 't_auth_clerk', PW);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', auth)).body.data.user.createMenu).toEqual([]);
    const res = await request(app).put('/api/v1/auth/me/create-menu').set('Authorization', auth).send({ keys: ['employee', 'site', 'employee'] });
    expect(res.status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', auth)).body.data.user.createMenu).toEqual(['employee', 'site']);
    expect((await request(app).put('/api/v1/auth/me/create-menu').set('Authorization', auth).send({ keys: ['<script>'] })).status).toBe(400);
  });

  it('password must be at least 8 characters; changing it signs out old sessions', async () => {
    const auth = await signIn(app, 't_auth_clerk', PW);
    const short = await request(app).put('/api/v1/auth/me/password').set('Authorization', auth).send({ current: PW, next: '1234567' });
    expect(short.status).toBe(400);
    const ok = await request(app).put('/api/v1/auth/me/password').set('Authorization', auth).send({ current: PW, next: 'Zz9#zz-long' });
    expect(ok.status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', auth)).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${ok.body.data.token}`)).status).toBe(200);
  });

  it('logout makes the token useless', async () => {
    const auth = await signIn(app, 't_auth_owner', PW);
    expect((await request(app).post('/api/v1/auth/logout').set('Authorization', auth)).status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', auth)).status).toBe(401);
  });

  it('a suspended company cannot sign in', async () => {
    await admin.company.update({ where: { id: A.company.id }, data: { status: 'suspended' } });
    const res = await request(app).post('/api/v1/auth/login').send({ loginId: 't_auth_owner', password: PW });
    expect(res.status).toBe(403);
    await admin.company.update({ where: { id: A.company.id }, data: { status: 'active' } });
  });
});
