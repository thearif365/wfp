-- The Phase 7 part 1 check allowed only 'hr' and 'correction'; the payroll steps add 'reversal' through payroll_adjustments_source.
ALTER TABLE "payroll_adjustments" DROP CONSTRAINT IF EXISTS "payroll_adjustments_source_check";
