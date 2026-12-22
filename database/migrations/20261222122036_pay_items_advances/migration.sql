-- CreateTable
CREATE TABLE "pay_components" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "basis" TEXT NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE,
    "note" TEXT,
    "set_by" TEXT NOT NULL,
    "set_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advances" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "given_on" DATE NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "how" TEXT NOT NULL,
    "per_payroll" DECIMAL(19,4),
    "parts" INTEGER,
    "starts_on" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "payment_method_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'active',
    "given_by" TEXT NOT NULL,
    "given_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_by" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,

    CONSTRAINT "advances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advance_recoveries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "advance_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "kind" TEXT NOT NULL,
    "payroll_item_id" UUID,
    "note" TEXT,
    "made_by" TEXT NOT NULL,
    "made_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "advance_recoveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_adjustments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "item_id" UUID,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "for_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'hr',
    "payroll_item_id" UUID,
    "made_by" TEXT NOT NULL,
    "made_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pay_components_tenant_id_employee_id_from_date_idx" ON "pay_components"("tenant_id", "employee_id", "from_date");

-- CreateIndex
CREATE INDEX "advances_tenant_id_employee_id_idx" ON "advances"("tenant_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "advances_tenant_id_id_key" ON "advances"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "advances_tenant_id_number_key" ON "advances"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "advance_recoveries_tenant_id_advance_id_idx" ON "advance_recoveries"("tenant_id", "advance_id");

-- CreateIndex
CREATE INDEX "payroll_adjustments_tenant_id_employee_id_for_date_idx" ON "payroll_adjustments"("tenant_id", "employee_id", "for_date");

-- AddForeignKey
ALTER TABLE "pay_components" ADD CONSTRAINT "pay_components_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_components" ADD CONSTRAINT "pay_components_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_components" ADD CONSTRAINT "pay_components_tenant_id_item_id_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "list_items"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "advances" ADD CONSTRAINT "advances_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advances" ADD CONSTRAINT "advances_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advances" ADD CONSTRAINT "advances_tenant_id_site_id_fkey" FOREIGN KEY ("tenant_id", "site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "advances" ADD CONSTRAINT "advances_tenant_id_payment_method_id_fkey" FOREIGN KEY ("tenant_id", "payment_method_id") REFERENCES "list_items"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "advance_recoveries" ADD CONSTRAINT "advance_recoveries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advance_recoveries" ADD CONSTRAINT "advance_recoveries_tenant_id_advance_id_fkey" FOREIGN KEY ("tenant_id", "advance_id") REFERENCES "advances"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_tenant_id_item_id_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "list_items"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Checks the application also makes, kept by the database too.
ALTER TABLE "pay_components" ADD CONSTRAINT "pay_components_basis_check" CHECK ("basis" IN ('day', 'period'));
ALTER TABLE "pay_components" ADD CONSTRAINT "pay_components_amount_check" CHECK ("amount" > 0);
ALTER TABLE "pay_components" ADD CONSTRAINT "pay_components_dates_check" CHECK ("to_date" IS NULL OR "to_date" >= "from_date");
ALTER TABLE "advances" ADD CONSTRAINT "advances_how_check" CHECK (
  ("how" = 'amount' AND "per_payroll" > 0 AND "parts" IS NULL) OR ("how" = 'parts' AND "parts" >= 1 AND "per_payroll" IS NULL) OR ("how" = 'all' AND "per_payroll" IS NULL AND "parts" IS NULL));
ALTER TABLE "advances" ADD CONSTRAINT "advances_amount_check" CHECK ("amount" > 0);
ALTER TABLE "advances" ADD CONSTRAINT "advances_status_check" CHECK ("status" IN ('active', 'cancelled'));
ALTER TABLE "advance_recoveries" ADD CONSTRAINT "advance_recoveries_amount_check" CHECK ("amount" > 0);
ALTER TABLE "advance_recoveries" ADD CONSTRAINT "advance_recoveries_kind_check" CHECK (("kind" = 'payroll' AND "payroll_item_id" IS NOT NULL) OR ("kind" = 'cash' AND "payroll_item_id" IS NULL));
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_kind_check" CHECK ("kind" IN ('earning', 'deduction'));
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_amount_check" CHECK ("amount" > 0);
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_source_check" CHECK ("source" IN ('hr', 'correction'));
