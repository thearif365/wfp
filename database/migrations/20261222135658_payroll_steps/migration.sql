-- AlterTable
ALTER TABLE "payroll_adjustments" ADD COLUMN     "corrects_item_id" UUID;

-- AlterTable
ALTER TABLE "payroll_runs" ADD COLUMN     "approved_at" TIMESTAMPTZ(3),
ADD COLUMN     "approved_by" TEXT,
ADD COLUMN     "finalized_at" TIMESTAMPTZ(3),
ADD COLUMN     "input_hash" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "reverse_reason" TEXT,
ADD COLUMN     "reversed_at" TIMESTAMPTZ(3),
ADD COLUMN     "steps" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "submitted_by_id" UUID;

-- AlterTable
ALTER TABLE "payroll_items" ADD COLUMN     "input" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "paid_by" TEXT,
ADD COLUMN     "paid_by_id" UUID,
ADD COLUMN     "paid_on" DATE;


-- Links to the payroll item that used a recovery or a one-off amount, or that a correction corrects.
ALTER TABLE "advance_recoveries" ADD CONSTRAINT "advance_recoveries_payroll_item" FOREIGN KEY ("tenant_id", "payroll_item_id") REFERENCES "payroll_items"("tenant_id", "id") ON DELETE RESTRICT;
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_payroll_item" FOREIGN KEY ("tenant_id", "payroll_item_id") REFERENCES "payroll_items"("tenant_id", "id") ON DELETE RESTRICT;
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_corrects_item" FOREIGN KEY ("tenant_id", "corrects_item_id") REFERENCES "payroll_items"("tenant_id", "id") ON DELETE RESTRICT;
CREATE INDEX "payroll_adjustments_corrects" ON "payroll_adjustments" ("tenant_id", "corrects_item_id");
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_source" CHECK (source IN ('hr', 'correction', 'reversal'));
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_reversed" CHECK (status <> 'reversed' OR (reversed_at IS NOT NULL AND reverse_reason IS NOT NULL));
