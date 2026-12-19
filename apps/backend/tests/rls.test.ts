import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withContext } from '../src/db/prisma';
import { audit } from '../src/services/audit';
import { provisionCompany } from '../src/services/company-setup';
import { nextDocNumber } from '../src/services/sequence';
import { admin, dropCompany, makeCompany } from './helpers';

// The code under test connects as wfp_app, which cannot bypass row-level security.
let A: Awaited<ReturnType<typeof makeCompany>>;
let B: Awaited<ReturnType<typeof makeCompany>>;
const NOBODY = '00000000-0000-0000-0000-000000000000';

beforeAll(async () => {
  A = await makeCompany('T_RLS_A');
  B = await makeCompany('T_RLS_B');
});
afterAll(async () => {
  await dropCompany('T_RLS_A');
  await dropCompany('T_RLS_B');
  await prisma.$disconnect();
  await admin.$disconnect();
});

describe('company isolation in the database', () => {
  it('a company sees only its own sites and company row', async () => {
    const seen = await withContext({ userId: NOBODY, tenantId: A.company.id }, async (tx) => ({
      sites: await tx.site.findMany(),
      companies: await tx.company.findMany(),
    }));
    expect(seen.sites.map((b) => b.id)).toEqual([A.site.id]);
    expect(seen.companies.map((c) => c.id)).toEqual([A.company.id]);
  });

  it('a company cannot write into another company', async () => {
    await expect(
      withContext({ userId: NOBODY, tenantId: A.company.id }, (tx) =>
        tx.site.create({ data: { tenantId: B.company.id, code: 'X', name: 'Sneaky' } })),
    ).rejects.toThrow();
  });

  it('without a context nothing is visible', async () => {
    expect(await prisma.site.count()).toBe(0);
    expect(await prisma.company.count()).toBe(0);
  });

  it('only the platform owner can create companies and see them all', async () => {
    await expect(
      withContext({ userId: NOBODY, tenantId: A.company.id }, (tx) => tx.company.create({ data: { code: 'T_RLS_C', name: 'C' } })),
    ).rejects.toThrow();
    const all = await withContext({ userId: NOBODY, platform: true }, (tx) => tx.company.findMany({ where: { code: { startsWith: 'T_RLS_' } } }));
    expect(all.length).toBe(2);
  });

  it('the platform owner\'s work is in the log, but only the platform owner can read it', async () => {
    const company = { userId: NOBODY, tenantId: A.company.id };
    const platform = { ...company, platform: true };
    await withContext(platform, (tx) => audit(tx, platform, { action: 'update', entity: 'by_platform_test' }));
    await withContext(company, (tx) => audit(tx, company, { action: 'update', entity: 'by_company_test' }));
    const seen = (c: typeof company) => withContext(c, async (tx) => (await tx.auditLog.findMany({ where: { tenantId: A.company.id, entity: { endsWith: '_test' } } })).map((r) => r.entity).sort());
    expect(await seen(company)).toEqual(['by_company_test']);
    expect(await seen(platform)).toEqual(['by_company_test', 'by_platform_test']);
    // Nobody in a company can write a row marked as the platform owner's.
    await expect(withContext(company, (tx) => tx.auditLog.create({ data: { tenantId: A.company.id, action: 'x', entity: 'x', byPlatform: true } }))).rejects.toThrow();
    // And the platform owner's own rows (no company) are closed too.
    await withContext({ userId: NOBODY, platform: true }, (tx) => audit(tx, { userId: NOBODY, platform: true }, { action: 'update', entity: 'platform_only' }));
    expect(await withContext(company, (tx) => tx.auditLog.count({ where: { entity: 'platform_only' } }))).toBe(0);
  });

  it('audit rows can be added but never changed', async () => {
    await withContext({ userId: NOBODY, tenantId: A.company.id }, (tx) =>
      audit(tx, { userId: NOBODY, tenantId: A.company.id }, { action: 'create', entity: 'test', after: { ok: true } }));
    await expect(
      withContext({ userId: NOBODY, tenantId: A.company.id }, (tx) => tx.auditLog.updateMany({ data: { action: 'changed' } })),
    ).rejects.toThrow();
  });
});

describe('document numbering', () => {
  it('numbers run per type, site and financial year', async () => {
    const ctx = { userId: NOBODY, tenantId: A.company.id };
    const nums = await withContext(ctx, async (tx) => {
      await provisionCompany(tx, A.company.id);
      return [
        await nextDocNumber(tx, A.company.id, 'LP', A.site.id, '2026-08-01'),
        await nextDocNumber(tx, A.company.id, 'LP', A.site.id, '2026-08-02'),
        await nextDocNumber(tx, A.company.id, 'SP', A.site.id, '2026-08-02'),
        // Financial year starts in July by default: June 2027 is still year 2026, July 2027 starts 2027.
        await nextDocNumber(tx, A.company.id, 'LP', A.site.id, '2027-06-30'),
        await nextDocNumber(tx, A.company.id, 'LP', A.site.id, '2027-07-01'),
      ];
    });
    expect(nums).toEqual(['LP-B1-26-00001', 'LP-B1-26-00002', 'SP-B1-26-00001', 'LP-B1-26-00003', 'LP-B1-27-00001']);
  });
});
