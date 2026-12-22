-- Row-level security: company data is isolated INSIDE the database.
-- Run as the table owner (wfp_migrator) after migrations: `pnpm db:policies`. Safe to re-run.
--
-- The API connects as wfp_app (cannot bypass RLS). For every request it opens a transaction and sets:
--   app.tenant_id  = the signed-in user's company
--   app.user_id    = the signed-in user
--   app.platform   = 'on' only for a verified platform owner
-- (see apps/backend/src/db/prisma.ts, withContext).

CREATE OR REPLACE FUNCTION app_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION app_is_platform() RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT coalesce(current_setting('app.platform', true), '') = 'on' $$;

-- Privileges for the application role.
GRANT USAGE ON SCHEMA public TO wfp_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO wfp_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO wfp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE wfp_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO wfp_app;
REVOKE ALL ON TABLE _prisma_migrations FROM wfp_app;
REVOKE UPDATE, DELETE ON TABLE audit_logs FROM wfp_app;   -- append-only

-- Plain company-owned tables: visible and writable only inside their own company.
-- ADD EVERY NEW COMPANY TABLE TO THIS ARRAY (tests/security.audit.test.ts checks it).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['company_settings','projects','sites','site_people','user_sites','list_items','doc_series','number_sequences','employees','employee_pay','assignments','employee_files','transfers','rules','rule_requests','attendance_statuses','public_holidays','attendance_days','attendance_entries','attendance_corrections','notifications','notification_deliveries','offline_sends','leave_requests','leave_adjustments','medical_leaves','pay_components','advances','advance_recoveries','payroll_adjustments','payroll_runs','payroll_items','payroll_lines','payroll_item_days','payroll_snapshots'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_all', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (tenant_id = (SELECT app_tenant_id())) WITH CHECK (tenant_id = (SELECT app_tenant_id()))', t || '_all', t);
  END LOOP;
END $$;

-- companies: a company sees itself; the platform owner sees and manages all.
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE companies FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS companies_sel ON companies;
DROP POLICY IF EXISTS companies_ins ON companies;
DROP POLICY IF EXISTS companies_upd ON companies;
DROP POLICY IF EXISTS companies_del ON companies;
CREATE POLICY companies_sel ON companies FOR SELECT USING (id = (SELECT app_tenant_id()) OR (SELECT app_is_platform()));
CREATE POLICY companies_ins ON companies FOR INSERT WITH CHECK ((SELECT app_is_platform()));
-- The Super Administrator may edit their own profile (name, address); the API stops them changing modules.
CREATE POLICY companies_upd ON companies FOR UPDATE USING (id = (SELECT app_tenant_id()) OR (SELECT app_is_platform()))
  WITH CHECK (id = (SELECT app_tenant_id()) OR (SELECT app_is_platform()));
CREATE POLICY companies_del ON companies FOR DELETE USING ((SELECT app_is_platform()));

-- users: company users see their own company; everyone sees themselves; the platform owner sees all.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_all ON users;
CREATE POLICY users_all ON users FOR ALL
  USING (tenant_id = (SELECT app_tenant_id()) OR id = (SELECT app_user_id()) OR (SELECT app_is_platform()))
  -- Writes must stay in the current company (nobody can move a user to another company, except the platform owner).
  WITH CHECK (tenant_id IS NOT DISTINCT FROM (SELECT app_tenant_id()) OR (SELECT app_is_platform()));

-- audit_logs: read and append only. by_platform marks the platform owner's own work, also inside a company:
-- only the platform owner can read it, and nobody can mislabel a row (the flag must match who is writing).
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_logs_sel ON audit_logs;
DROP POLICY IF EXISTS audit_logs_ins ON audit_logs;
CREATE POLICY audit_logs_sel ON audit_logs FOR SELECT
  USING ((tenant_id = (SELECT app_tenant_id()) AND NOT by_platform) OR (SELECT app_is_platform()));
CREATE POLICY audit_logs_ins ON audit_logs FOR INSERT
  WITH CHECK (by_platform = (SELECT app_is_platform()) AND (tenant_id = (SELECT app_tenant_id()) OR (tenant_id IS NULL AND (SELECT app_is_platform()))));

-- Global tables: everyone signed in may read; only the platform owner may change.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['platform_settings','themes'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_sel', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_write', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (true)', t || '_sel', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING ((SELECT app_is_platform())) WITH CHECK ((SELECT app_is_platform()))', t || '_write', t);
  END LOOP;
END $$;
