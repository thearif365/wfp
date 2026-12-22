-- AlterTable
ALTER TABLE "attendance_entries" ADD COLUMN     "medical_id" UUID;

-- CreateTable
CREATE TABLE "medical_leaves" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "days" DECIMAL(6,2) NOT NULL,
    "paid_days" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "dates" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reported_by" TEXT NOT NULL,
    "reported_by_id" UUID NOT NULL,
    "reported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "from_phone" BOOLEAN NOT NULL DEFAULT false,
    "certificate_id" UUID,
    "comment" TEXT,
    "comment_by" TEXT,
    "decided_by" TEXT,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),

    CONSTRAINT "medical_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "medical_leaves_tenant_id_status_reported_at_idx" ON "medical_leaves"("tenant_id", "status", "reported_at");

-- CreateIndex
CREATE INDEX "medical_leaves_tenant_id_employee_id_from_date_idx" ON "medical_leaves"("tenant_id", "employee_id", "from_date");

-- CreateIndex
CREATE INDEX "medical_leaves_tenant_id_site_id_idx" ON "medical_leaves"("tenant_id", "site_id");

-- CreateIndex
CREATE UNIQUE INDEX "medical_leaves_tenant_id_id_key" ON "medical_leaves"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_files_tenant_id_id_key" ON "employee_files"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "attendance_entries_tenant_id_medical_id_idx" ON "attendance_entries"("tenant_id", "medical_id");

-- AddForeignKey
ALTER TABLE "attendance_entries" ADD CONSTRAINT "attendance_entries_tenant_id_medical_id_fkey" FOREIGN KEY ("tenant_id", "medical_id") REFERENCES "medical_leaves"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "medical_leaves" ADD CONSTRAINT "medical_leaves_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medical_leaves" ADD CONSTRAINT "medical_leaves_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medical_leaves" ADD CONSTRAINT "medical_leaves_tenant_id_site_id_fkey" FOREIGN KEY ("tenant_id", "site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "medical_leaves" ADD CONSTRAINT "medical_leaves_tenant_id_certificate_id_fkey" FOREIGN KEY ("tenant_id", "certificate_id") REFERENCES "employee_files"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

