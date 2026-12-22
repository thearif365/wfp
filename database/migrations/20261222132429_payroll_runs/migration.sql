-- CreateTable
CREATE TABLE "payroll_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "scope" TEXT NOT NULL,
    "site_id" UUID,
    "project_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'calculated',
    "people" INTEGER NOT NULL DEFAULT 0,
    "gross" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "deductions" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "advances" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "net" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "problems" JSONB NOT NULL DEFAULT '[]',
    "calculated_at" TIMESTAMPTZ(3) NOT NULL,
    "calculated_by" TEXT NOT NULL,
    "calculated_by_id" UUID NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "employee_number" TEXT NOT NULL,
    "employee_name" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "site_name" TEXT NOT NULL,
    "days_paid" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "overtime_hours" DECIMAL(7,2) NOT NULL DEFAULT 0,
    "gross" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "deductions" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "advances" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "rounding" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "net" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "short" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "problems" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "payroll_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "sort" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "quantity" DECIMAL(9,2),
    "rate" DECIMAL(19,4),
    "amount" DECIMAL(19,4) NOT NULL,
    "ref_id" UUID,

    CONSTRAINT "payroll_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_item_days" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "site_id" UUID NOT NULL,
    "project_id" UUID,
    "day_kind" TEXT NOT NULL,
    "holiday" TEXT,
    "state" TEXT NOT NULL,
    "status_code" TEXT,
    "meaning" TEXT,
    "hours" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "overtime" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "wage" DECIMAL(19,4),
    "part" DECIMAL(6,4) NOT NULL DEFAULT 0,
    "pay" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "overtime_pay" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "note" TEXT,

    CONSTRAINT "payroll_item_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_snapshots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "rules" JSONB NOT NULL,
    "holidays" JSONB NOT NULL,
    "statuses" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payroll_runs_tenant_id_category_period_from_idx" ON "payroll_runs"("tenant_id", "category", "period_from");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_runs_tenant_id_id_key" ON "payroll_runs"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_runs_tenant_id_number_key" ON "payroll_runs"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "payroll_items_tenant_id_run_id_idx" ON "payroll_items"("tenant_id", "run_id");

-- CreateIndex
CREATE INDEX "payroll_items_tenant_id_employee_id_period_from_idx" ON "payroll_items"("tenant_id", "employee_id", "period_from");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_items_tenant_id_id_key" ON "payroll_items"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "payroll_lines_tenant_id_item_id_idx" ON "payroll_lines"("tenant_id", "item_id");

-- CreateIndex
CREATE INDEX "payroll_item_days_tenant_id_site_id_date_idx" ON "payroll_item_days"("tenant_id", "site_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_item_days_tenant_id_item_id_date_key" ON "payroll_item_days"("tenant_id", "item_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_snapshots_tenant_id_run_id_key" ON "payroll_snapshots"("tenant_id", "run_id");

-- AddForeignKey
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_tenant_id_site_id_fkey" FOREIGN KEY ("tenant_id", "site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_tenant_id_project_id_fkey" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_tenant_id_run_id_fkey" FOREIGN KEY ("tenant_id", "run_id") REFERENCES "payroll_runs"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_tenant_id_site_id_fkey" FOREIGN KEY ("tenant_id", "site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_tenant_id_item_id_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "payroll_items"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_item_days" ADD CONSTRAINT "payroll_item_days_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_item_days" ADD CONSTRAINT "payroll_item_days_tenant_id_item_id_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "payroll_items"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_snapshots" ADD CONSTRAINT "payroll_snapshots_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_snapshots" ADD CONSTRAINT "payroll_snapshots_tenant_id_run_id_fkey" FOREIGN KEY ("tenant_id", "run_id") REFERENCES "payroll_runs"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Nobody is paid twice for a day: two active items of one person may not have overlapping periods (btree_gist comes with the employees migration).
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_once"
  EXCLUDE USING gist (tenant_id WITH =, employee_id WITH =, daterange(period_from, period_to, '[]') WITH &&) WHERE (active);

ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_category" CHECK (category IN ('labor', 'staff'));
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_period" CHECK (period_to >= period_from);
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_scope" CHECK (
  (scope = 'site' AND site_id IS NOT NULL AND project_id IS NULL) OR (scope = 'project' AND project_id IS NOT NULL AND site_id IS NULL)
  OR (scope = 'company' AND site_id IS NULL AND project_id IS NULL));
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_status" CHECK (status IN ('calculated', 'review', 'pending', 'approved', 'finalized', 'paid', 'reversed'));
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_period" CHECK (period_to >= period_from);
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_net" CHECK (net >= 0);
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_kind" CHECK (kind IN ('earning', 'deduction', 'advance', 'rounding'));
ALTER TABLE "payroll_item_days" ADD CONSTRAINT "payroll_item_days_kind" CHECK (day_kind IN ('work', 'weekly', 'public'));
ALTER TABLE "payroll_item_days" ADD CONSTRAINT "payroll_item_days_state" CHECK (state IN ('submitted', 'draft', 'left', 'missing', 'none'));
