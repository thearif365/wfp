-- Sign-in lookup. At sign-in nobody is known yet, so row-level security would hide every user.
-- This function (owned by wfp_migrator, which bypasses RLS) returns ONLY the one user whose User ID
-- was typed, and only what the API needs to check the password. Safe to re-run.
CREATE OR REPLACE FUNCTION auth_find_user(p_login text)
RETURNS TABLE (
  id uuid, tenant_id uuid, password_hash text, role text, is_active boolean,
  locked_until timestamptz, failed_logins int, token_version int, company_status text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.id, u.tenant_id, u.password_hash, u.role, u.is_active,
         u.locked_until, u.failed_logins, u.token_version, c.status
  FROM users u LEFT JOIN companies c ON c.id = u.tenant_id
  WHERE u.login_id = lower(trim(p_login))
$$;

REVOKE ALL ON FUNCTION auth_find_user(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_user(text) TO wfp_app;

-- PIN sign-in (company rule keeperSignIn): finds the person by mobile number, only where a PIN is set.
-- The company's rule, the role and the phone code are checked by the API after the PIN is right.
CREATE OR REPLACE FUNCTION auth_find_mobile(p_mobile text)
RETURNS TABLE (
  id uuid, tenant_id uuid, pin_hash text, role text, is_active boolean,
  locked_until timestamptz, failed_logins int, token_version int, company_status text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.id, u.tenant_id, u.pin_hash, u.role, u.is_active,
         u.locked_until, u.failed_logins, u.token_version, c.status
  FROM users u LEFT JOIN companies c ON c.id = u.tenant_id
  WHERE u.mobile = p_mobile AND u.pin_hash IS NOT NULL
$$;

REVOKE ALL ON FUNCTION auth_find_mobile(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_mobile(text) TO wfp_app;
