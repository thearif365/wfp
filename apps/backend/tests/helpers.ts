import argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import type { Express } from 'express';

/** Table-owner client for test setup and cleanup only (bypasses RLS). The code under test uses the app role. */
export const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL_ADMIN } } });

/** Creates a throw-away company with one site. Remove it with dropCompany. */
export async function makeCompany(code: string, enabledModules: string[] = []) {
  await dropCompany(code);
  const company = await admin.company.create({ data: { code, name: `Test ${code}`, enabledModules } });
  const site = await admin.site.create({ data: { tenantId: company.id, code: 'B1', name: 'Site 1', kind: 'head_office' } });
  return { company, site };
}

export async function dropCompany(code: string) {
  const c = await admin.company.findUnique({ where: { code } });
  if (!c) return;
  await admin.advanceRecovery.deleteMany({ where: { tenantId: c.id } });
  await admin.payrollAdjustment.deleteMany({ where: { tenantId: c.id } });
  await admin.payrollRun.deleteMany({ where: { tenantId: c.id } });
  await admin.attendanceDay.deleteMany({ where: { tenantId: c.id } });
  await admin.employee.deleteMany({ where: { tenantId: c.id } });
  await admin.numberSequence.deleteMany({ where: { tenantId: c.id } });
  await admin.company.delete({ where: { id: c.id } }); // cascades to sites, users, lists, settings
}

/** Creates (or replaces) a user directly in the database. */
export async function makeUser(loginId: string, password: string, role: string, tenantId: string | null = null) {
  await admin.user.deleteMany({ where: { loginId } });
  return admin.user.create({ data: { loginId, name: `Test ${loginId}`, role, tenantId, passwordHash: await argon2.hash(password) } });
}

/** Signs in through the API and returns an Authorization header value. */
export async function signIn(app: Express, loginId: string, password: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ loginId, password });
  if (res.status !== 200) throw new Error(`sign-in failed for ${loginId}: ${res.status} ${JSON.stringify(res.body)}`);
  return `Bearer ${res.body.data.token}`;
}
