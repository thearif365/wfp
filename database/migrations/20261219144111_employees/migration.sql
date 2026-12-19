-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "father_name" TEXT,
    "cnic" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "designation_id" UUID NOT NULL,
    "department_id" UUID,
    "joining_date" DATE NOT NULL,
    "leaving_date" DATE,
    "leaving_reason" TEXT,
    "notes" TEXT,
    "payment_method_id" UUID,
    "bank_name" TEXT,
    "account_title" TEXT,
    "account_number" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_pay" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "from_date" DATE NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "reason" TEXT,
    "set_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_pay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employees_tenant_id_category_name_idx" ON "employees"("tenant_id", "category", "name");

-- CreateIndex
CREATE INDEX "employees_tenant_id_cnic_idx" ON "employees"("tenant_id", "cnic");

-- CreateIndex
CREATE UNIQUE INDEX "employees_tenant_id_number_key" ON "employees"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "employees_tenant_id_id_key" ON "employees"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_pay_tenant_id_employee_id_from_date_key" ON "employee_pay"("tenant_id", "employee_id", "from_date");

-- CreateIndex
CREATE INDEX "assignments_tenant_id_employee_id_from_date_idx" ON "assignments"("tenant_id", "employee_id", "from_date");

-- CreateIndex
CREATE INDEX "assignments_tenant_id_site_id_idx" ON "assignments"("tenant_id", "site_id");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_tenant_id_designation_id_fkey" FOREIGN KEY ("tenant_id", "designation_id") REFERENCES "list_items"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_tenant_id_department_id_fkey" FOREIGN KEY ("tenant_id", "department_id") REFERENCES "list_items"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_tenant_id_payment_method_id_fkey" FOREIGN KEY ("tenant_id", "payment_method_id") REFERENCES "list_items"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "employee_pay" ADD CONSTRAINT "employee_pay_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_tenant_id_site_id_fkey" FOREIGN KEY ("tenant_id", "site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Written by hand from here: rules Prisma cannot describe.

-- Lets a constraint compare an id and a date range together. Comes with PostgreSQL; the database's owner may switch it on.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Nobody is at two sites on one day.
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_no_overlap"
  EXCLUDE USING gist ("employee_id" WITH =, daterange("from_date", "to_date", '[]') WITH &&);
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_dates_check" CHECK ("to_date" >= "from_date");

-- One CNIC, one person at work. Someone who left keeps the number on their old record.
CREATE UNIQUE INDEX "employees_one_working_cnic" ON "employees" ("tenant_id", "cnic") WHERE "leaving_date" IS NULL;
ALTER TABLE "employees" ADD CONSTRAINT "employees_category_check" CHECK ("category" IN ('labor', 'staff'));
ALTER TABLE "employees" ADD CONSTRAINT "employees_cnic_check" CHECK ("cnic" ~ '^[1-9][0-9]{12}$');
ALTER TABLE "employees" ADD CONSTRAINT "employees_dates_check" CHECK ("leaving_date" >= "joining_date");
ALTER TABLE "employee_pay" ADD CONSTRAINT "employee_pay_amount_check" CHECK ("amount" > 0);
