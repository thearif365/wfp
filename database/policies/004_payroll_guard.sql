-- An approved payroll never changes silently (docs/ARCHITECTURE.md section 8). From "approved" on, the database itself refuses
-- changes to the run's figures, its items, lines, days and snapshot. What may still move:
--   payroll_runs:  the step columns (status, steps, approved_*, finalized_at, reversed_at, reverse_reason, submitted_by_id)
--   payroll_items: paid_on, paid_by, paid_by_id (marking paid), active (a reversal frees the days), and slip_number once (at finalize)
-- A reversed run changes no more. Deleting the whole company or restoring a backup sets app.payroll_unlock for its transaction;
-- the table owner (wfp_migrator, maintenance and tests) is not held.

CREATE OR REPLACE FUNCTION payroll_unlocked() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT current_user = 'wfp_migrator' OR coalesce(current_setting('app.payroll_unlock', true), '') = 'on'
$$;

CREATE OR REPLACE FUNCTION payroll_run_frozen(run uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT status IN ('approved', 'finalized', 'paid', 'reversed') FROM payroll_runs WHERE id = run), false)
$$;

CREATE OR REPLACE FUNCTION payroll_runs_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  steps text[] := ARRAY['status', 'steps', 'submitted_by_id', 'approved_by', 'approved_at', 'finalized_at', 'reversed_at', 'reverse_reason'];
BEGIN
  IF payroll_unlocked() THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF OLD.status NOT IN ('approved', 'finalized', 'paid', 'reversed') THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'payroll_frozen: an approved payroll cannot be deleted'; END IF;
  IF OLD.status = 'reversed' THEN RAISE EXCEPTION 'payroll_frozen: a reversed payroll does not change'; END IF;
  IF (to_jsonb(NEW) - steps) <> (to_jsonb(OLD) - steps) THEN RAISE EXCEPTION 'payroll_frozen: the figures of an approved payroll do not change'; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION payroll_items_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  free text[] := ARRAY['paid_on', 'paid_by', 'paid_by_id', 'active'];
BEGIN
  IF payroll_unlocked() THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF TG_OP = 'INSERT' THEN
    IF payroll_run_frozen(NEW.run_id) THEN RAISE EXCEPTION 'payroll_frozen: nobody is added to an approved payroll'; END IF;
    RETURN NEW;
  END IF;
  IF NOT payroll_run_frozen(OLD.run_id) THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'payroll_frozen: nobody is taken out of an approved payroll'; END IF;
  IF OLD.slip_number IS NOT NULL AND NEW.slip_number IS DISTINCT FROM OLD.slip_number THEN RAISE EXCEPTION 'payroll_frozen: a wage slip number does not change'; END IF;
  IF (to_jsonb(NEW) - free - 'slip_number') <> (to_jsonb(OLD) - free - 'slip_number') THEN RAISE EXCEPTION 'payroll_frozen: the pay of an approved payroll does not change'; END IF;
  RETURN NEW;
END $$;

-- Lines and days: nothing changes once the run is approved.
CREATE OR REPLACE FUNCTION payroll_parts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  item uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.item_id ELSE NEW.item_id END;
BEGIN
  IF payroll_unlocked() THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF payroll_run_frozen((SELECT run_id FROM payroll_items WHERE id = item)) THEN RAISE EXCEPTION 'payroll_frozen: the lines and days of an approved payroll do not change'; END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

CREATE OR REPLACE FUNCTION payroll_snapshots_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  run uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.run_id ELSE NEW.run_id END;
BEGIN
  IF payroll_unlocked() THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF payroll_run_frozen(run) THEN RAISE EXCEPTION 'payroll_frozen: the copy of rules of an approved payroll does not change'; END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

DROP TRIGGER IF EXISTS payroll_runs_frozen ON payroll_runs;
CREATE TRIGGER payroll_runs_frozen BEFORE UPDATE OR DELETE ON payroll_runs FOR EACH ROW EXECUTE FUNCTION payroll_runs_guard();
DROP TRIGGER IF EXISTS payroll_items_frozen ON payroll_items;
CREATE TRIGGER payroll_items_frozen BEFORE INSERT OR UPDATE OR DELETE ON payroll_items FOR EACH ROW EXECUTE FUNCTION payroll_items_guard();
DROP TRIGGER IF EXISTS payroll_lines_frozen ON payroll_lines;
CREATE TRIGGER payroll_lines_frozen BEFORE INSERT OR UPDATE OR DELETE ON payroll_lines FOR EACH ROW EXECUTE FUNCTION payroll_parts_guard();
DROP TRIGGER IF EXISTS payroll_item_days_frozen ON payroll_item_days;
CREATE TRIGGER payroll_item_days_frozen BEFORE INSERT OR UPDATE OR DELETE ON payroll_item_days FOR EACH ROW EXECUTE FUNCTION payroll_parts_guard();
DROP TRIGGER IF EXISTS payroll_snapshots_frozen ON payroll_snapshots;
CREATE TRIGGER payroll_snapshots_frozen BEFORE INSERT OR UPDATE OR DELETE ON payroll_snapshots FOR EACH ROW EXECUTE FUNCTION payroll_snapshots_guard();
