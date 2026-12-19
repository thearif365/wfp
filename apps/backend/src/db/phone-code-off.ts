/**
 * Switches off the phone code of one User ID, on the server itself. Only for a platform owner who lost both the phone and the
 * recovery codes: everyone else asks their administrator. Run: pnpm phone-code:off <User ID>
 */
import { PrismaClient } from '@prisma/client';
import { normalizeLoginId } from '@wfp/shared';

const db = new PrismaClient(); // uses DATABASE_URL_ADMIN from schema.prisma

async function main() {
  const loginId = normalizeLoginId(process.argv[2] ?? '');
  if (!loginId) throw new Error('Give the User ID, e.g. pnpm phone-code:off admin');
  const user = await db.user.findUnique({ where: { loginId } });
  if (!user) throw new Error(`There is no user "${loginId}".`);
  if (!user.totpEnabledAt) { console.log(`The phone code of "${loginId}" is already off.`); return; }
  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { totpSecret: null, totpPending: null, totpEnabledAt: null, totpLastStep: 0, recoveryCodes: [], tokenVersion: { increment: 1 } } }),
    db.auditLog.create({ data: { tenantId: user.tenantId, byPlatform: user.role === 'platform_owner', action: 'phone_code_off', entity: 'user', recordId: user.id, after: { on: 'the server' } } }),
  ]);
  console.log(`Phone code switched off for "${loginId}". Sign in with the password and set it up again.`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => db.$disconnect());
