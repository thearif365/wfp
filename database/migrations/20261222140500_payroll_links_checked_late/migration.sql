-- The links to payroll items are checked at the end of each statement (NO ACTION), not at once (RESTRICT): deleting a whole
-- company removes items and the amounts that point at them in one cascade.
ALTER TABLE "advance_recoveries" DROP CONSTRAINT "advance_recoveries_payroll_item";
ALTER TABLE "advance_recoveries" ADD CONSTRAINT "advance_recoveries_payroll_item" FOREIGN KEY ("tenant_id", "payroll_item_id") REFERENCES "payroll_items"("tenant_id", "id");
ALTER TABLE "payroll_adjustments" DROP CONSTRAINT "payroll_adjustments_payroll_item";
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_payroll_item" FOREIGN KEY ("tenant_id", "payroll_item_id") REFERENCES "payroll_items"("tenant_id", "id");
ALTER TABLE "payroll_adjustments" DROP CONSTRAINT "payroll_adjustments_corrects_item";
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_corrects_item" FOREIGN KEY ("tenant_id", "corrects_item_id") REFERENCES "payroll_items"("tenant_id", "id");
