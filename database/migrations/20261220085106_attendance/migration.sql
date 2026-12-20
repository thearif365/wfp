-- CreateTable
CREATE TABLE "attendance_days" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "category" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 1,
    "submitted_by" TEXT,
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(3),
    "late" BOOLEAN NOT NULL DEFAULT false,
    "approval" TEXT NOT NULL DEFAULT 'none',
    "approved_by" TEXT,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "locked_at" TIMESTAMPTZ(3),
    "reopened_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "day_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "employee_id" UUID NOT NULL,
    "status_id" UUID NOT NULL,
    "hours" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "overtime" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "overtime_status" TEXT NOT NULL DEFAULT 'none',
    "remarks" TEXT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attendance_days_tenant_id_date_idx" ON "attendance_days"("tenant_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_days_tenant_id_site_id_date_category_key" ON "attendance_days"("tenant_id", "site_id", "date", "category");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_days_tenant_id_id_date_key" ON "attendance_days"("tenant_id", "id", "date");

-- CreateIndex
CREATE INDEX "attendance_entries_tenant_id_day_id_idx" ON "attendance_entries"("tenant_id", "day_id");

-- CreateIndex
CREATE INDEX "attendance_entries_tenant_id_status_id_idx" ON "attendance_entries"("tenant_id", "status_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_entries_tenant_id_employee_id_date_key" ON "attendance_entries"("tenant_id", "employee_id", "date");

-- AddForeignKey
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_tenant_id_site_id_fkey" FOREIGN KEY ("tenant_id", "site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "attendance_entries" ADD CONSTRAINT "attendance_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_entries" ADD CONSTRAINT "attendance_entries_tenant_id_day_id_date_fkey" FOREIGN KEY ("tenant_id", "day_id", "date") REFERENCES "attendance_days"("tenant_id", "id", "date") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_entries" ADD CONSTRAINT "attendance_entries_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "attendance_entries" ADD CONSTRAINT "attendance_entries_tenant_id_status_id_fkey" FOREIGN KEY ("tenant_id", "status_id") REFERENCES "attendance_statuses"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Written by hand from here: rules Prisma cannot describe.
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_category_check" CHECK ("category" IN ('labor', 'staff'));
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_status_check" CHECK ("status" IN ('draft', 'submitted') AND ("status" = 'submitted') = ("submitted_at" IS NOT NULL));
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_approval_check" CHECK ("approval" IN ('none', 'waiting', 'approved'));
-- Only a submitted sheet is locked, and never while it still waits for approval.
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_lock_check" CHECK ("locked_at" IS NULL OR ("status" = 'submitted' AND "approval" <> 'waiting'));
ALTER TABLE "attendance_entries" ADD CONSTRAINT "attendance_entries_hours_check" CHECK ("hours" >= 0 AND "overtime" >= 0 AND "hours" + "overtime" <= 24);
ALTER TABLE "attendance_entries" ADD CONSTRAINT "attendance_entries_overtime_check" CHECK ("overtime_status" IN ('none', 'pending', 'approved', 'refused'));
