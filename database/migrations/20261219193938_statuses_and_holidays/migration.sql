-- CreateTable
CREATE TABLE "attendance_statuses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_ur" TEXT,
    "meaning" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'both',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "attendance_statuses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public_holidays" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_ur" TEXT,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "project_id" UUID,
    "site_id" UUID,
    "labor" TEXT NOT NULL DEFAULT 'rule',
    "staff" TEXT NOT NULL DEFAULT 'rule',
    "expected" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "public_holidays_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "attendance_statuses_tenant_id_code_key" ON "attendance_statuses"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_statuses_tenant_id_id_key" ON "attendance_statuses"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "public_holidays_tenant_id_from_date_idx" ON "public_holidays"("tenant_id", "from_date");

-- AddForeignKey
ALTER TABLE "attendance_statuses" ADD CONSTRAINT "attendance_statuses_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_holidays" ADD CONSTRAINT "public_holidays_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_holidays" ADD CONSTRAINT "public_holidays_tenant_id_project_id_fkey" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "public_holidays" ADD CONSTRAINT "public_holidays_tenant_id_site_id_fkey" FOREIGN KEY ("tenant_id", "site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Written by hand from here: rules Prisma cannot describe.
ALTER TABLE "attendance_statuses" ADD CONSTRAINT "attendance_statuses_meaning_check" CHECK ("meaning" IN ('present', 'half', 'absent', 'paid_leave', 'unpaid_leave', 'medical', 'holiday'));
ALTER TABLE "attendance_statuses" ADD CONSTRAINT "attendance_statuses_category_check" CHECK ("category" IN ('both', 'labor', 'staff'));
ALTER TABLE "public_holidays" ADD CONSTRAINT "public_holidays_dates_check" CHECK ("to_date" >= "from_date");
ALTER TABLE "public_holidays" ADD CONSTRAINT "public_holidays_scope_check" CHECK (num_nonnulls("project_id", "site_id") <= 1);
ALTER TABLE "public_holidays" ADD CONSTRAINT "public_holidays_pay_check" CHECK ("labor" IN ('rule', 'paid', 'unpaid', 'none') AND "staff" IN ('rule', 'paid', 'unpaid', 'none'));
-- One holiday at a time for the same place.
ALTER TABLE "public_holidays" ADD CONSTRAINT "public_holidays_no_overlap" EXCLUDE USING gist (
  "tenant_id" WITH =,
  (COALESCE("project_id", "site_id", '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
  daterange("from_date", "to_date", '[]') WITH &&
);
