-- CreateTable
CREATE TABLE "rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "project_id" UUID,
    "site_id" UUID,
    "employee_id" UUID,
    "category" TEXT,
    "value" JSONB NOT NULL,
    "before" JSONB NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE,
    "status" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" TEXT,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "note" TEXT,
    "cut_id" UUID,
    "resumes_id" UUID,

    CONSTRAINT "rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rules_tenant_id_key_from_date_idx" ON "rules"("tenant_id", "key", "from_date");

-- AddForeignKey
ALTER TABLE "rules" ADD CONSTRAINT "rules_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rules" ADD CONSTRAINT "rules_tenant_id_project_id_fkey" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "rules" ADD CONSTRAINT "rules_tenant_id_site_id_fkey" FOREIGN KEY ("tenant_id", "site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "rules" ADD CONSTRAINT "rules_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Written by hand from here: rules Prisma cannot describe.
ALTER TABLE "rules" ADD CONSTRAINT "rules_status_check" CHECK ("status" IN ('active', 'pending', 'refused', 'replaced', 'removed'));
ALTER TABLE "rules" ADD CONSTRAINT "rules_category_check" CHECK ("category" IN ('labor', 'staff'));
ALTER TABLE "rules" ADD CONSTRAINT "rules_dates_check" CHECK ("to_date" IS NULL OR "to_date" >= "from_date");
ALTER TABLE "rules" ADD CONSTRAINT "rules_scope_check" CHECK (num_nonnulls("project_id", "site_id", "employee_id") <= 1);
-- One value at a time for the same rule, place and kind of worker (btree_gist comes with the employees migration).
ALTER TABLE "rules" ADD CONSTRAINT "rules_no_overlap" EXCLUDE USING gist (
  "tenant_id" WITH =, "key" WITH =,
  (COALESCE("project_id", "site_id", "employee_id", '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
  (COALESCE("category", '')) WITH =,
  daterange("from_date", "to_date", '[]') WITH &&
) WHERE ("status" = 'active');
