-- CreateTable
CREATE TABLE "transfers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "from_site_id" UUID NOT NULL,
    "to_site_id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "requested_by" TEXT NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" TEXT,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "note" TEXT,

    CONSTRAINT "transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "transfers_tenant_id_status_requested_at_idx" ON "transfers"("tenant_id", "status", "requested_at");

-- CreateIndex
CREATE INDEX "transfers_tenant_id_employee_id_idx" ON "transfers"("tenant_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "transfers_tenant_id_number_key" ON "transfers"("tenant_id", "number");

-- AddForeignKey
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_tenant_id_from_site_id_fkey" FOREIGN KEY ("tenant_id", "from_site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_tenant_id_to_site_id_fkey" FOREIGN KEY ("tenant_id", "to_site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Written by hand from here: rules Prisma cannot describe.
-- One request at a time for each person.
CREATE UNIQUE INDEX "transfers_one_pending" ON "transfers" ("employee_id") WHERE "status" = 'pending';
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_status_check" CHECK ("status" IN ('pending', 'approved', 'refused', 'cancelled'));
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_sites_check" CHECK ("from_site_id" <> "to_site_id");
