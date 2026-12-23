-- Lets the API refresh the planner's statistics of the payroll tables (ANALYZE) right after it writes a large payroll.
-- Why: the speed test (apps/backend/tests-perf/perf.ts) calculated a payroll of 1,700 workers again 39 s later, because the
-- tables were last measured nearly empty; each of the 1,700 cascaded deletes then read the whole day table. Autovacuum measures
-- them again within a minute or so, but a payroll calculated twice in that minute (go-live, or the first big payroll) waits.
-- MAINTAIN exists from PostgreSQL 17 on; on older servers this does nothing and the API's ANALYZE is skipped with a warning.
-- Safe to run again.
DO $$
BEGIN
  IF current_setting('server_version_num')::int >= 170000 THEN
    EXECUTE 'GRANT MAINTAIN ON TABLE payroll_items, payroll_lines, payroll_item_days TO wfp_app';
  END IF;
END $$;
