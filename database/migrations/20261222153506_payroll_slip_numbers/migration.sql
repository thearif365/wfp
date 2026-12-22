-- AlterTable
ALTER TABLE "payroll_items" ADD COLUMN     "slip_number" TEXT;


-- One slip number is never given twice in a company.
CREATE UNIQUE INDEX "payroll_items_slip_number" ON "payroll_items"("tenant_id", "slip_number") WHERE "slip_number" IS NOT NULL;
