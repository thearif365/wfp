-- AlterTable
ALTER TABLE "attendance_entries" ADD COLUMN     "overtime_asked_by_id" UUID,
ADD COLUMN     "overtime_at" TIMESTAMPTZ(3),
ADD COLUMN     "overtime_by" TEXT,
ADD COLUMN     "overtime_note" TEXT;

-- CreateTable
CREATE TABLE "attendance_corrections" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "category" TEXT NOT NULL,
    "old_status_id" UUID,
    "old_hours" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "old_overtime" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "old_remarks" TEXT,
    "new_status_id" UUID NOT NULL,
    "new_hours" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "new_overtime" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "new_remarks" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "requested_by" TEXT NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" TEXT,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "note" TEXT,

    CONSTRAINT "attendance_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attendance_corrections_tenant_id_status_requested_at_idx" ON "attendance_corrections"("tenant_id", "status", "requested_at");

-- CreateIndex
CREATE INDEX "attendance_corrections_tenant_id_site_id_date_idx" ON "attendance_corrections"("tenant_id", "site_id", "date");

-- CreateIndex
CREATE INDEX "attendance_corrections_tenant_id_employee_id_date_idx" ON "attendance_corrections"("tenant_id", "employee_id", "date");

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_tenant_id_site_id_fkey" FOREIGN KEY ("tenant_id", "site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_tenant_id_old_status_id_fkey" FOREIGN KEY ("tenant_id", "old_status_id") REFERENCES "attendance_statuses"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_tenant_id_new_status_id_fkey" FOREIGN KEY ("tenant_id", "new_status_id") REFERENCES "attendance_statuses"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Written by hand from here: rules Prisma cannot describe.
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_status_check" CHECK ("status" IN ('pending', 'approved', 'refused', 'cancelled') AND ("status" <> 'pending' OR "decided_at" IS NULL));
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_hours_check" CHECK ("new_hours" >= 0 AND "new_overtime" >= 0 AND "new_hours" + "new_overtime" <= 24);
-- One waiting request per person and date.
CREATE UNIQUE INDEX "attendance_corrections_waiting_key" ON "attendance_corrections"("tenant_id", "employee_id", "date") WHERE "status" = 'pending';
