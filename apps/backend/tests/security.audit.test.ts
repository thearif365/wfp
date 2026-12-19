import { afterAll, describe, expect, it } from 'vitest';
import { admin } from './helpers';

// Fails when a table is added without row-level security, or the API role gets too much power.
afterAll(() => admin.$disconnect());

describe('security audit', () => {
  it('every table has row-level security switched on and forced', async () => {
    const rows = await admin.$queryRaw<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }[]>`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'`;
    const missing = rows.filter((r) => !r.relrowsecurity || !r.relforcerowsecurity).map((r) => r.relname);
    expect(missing, `add these tables to database/policies/001_rls.sql: ${missing.join(', ')}`).toEqual([]);
  });

  it('every table with tenant_id is in a policy', async () => {
    const rows = await admin.$queryRaw<{ table_name: string }[]>`
      SELECT DISTINCT c.table_name FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id'
        AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.tablename = c.table_name)`;
    expect(rows.map((r) => r.table_name)).toEqual([]);
  });

  it('the API role cannot bypass row-level security', async () => {
    const [r] = await admin.$queryRaw<{ rolbypassrls: boolean; rolsuper: boolean }[]>`
      SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = 'wfp_app'`;
    expect(r).toEqual({ rolbypassrls: false, rolsuper: false });
  });
});
