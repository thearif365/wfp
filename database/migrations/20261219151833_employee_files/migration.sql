-- CreateTable
CREATE TABLE "employee_files" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "type_id" UUID,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "valid_until" DATE,
    "note" TEXT,
    "added_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employee_files_tenant_id_employee_id_idx" ON "employee_files"("tenant_id", "employee_id");

-- AddForeignKey
ALTER TABLE "employee_files" ADD CONSTRAINT "employee_files_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_files" ADD CONSTRAINT "employee_files_tenant_id_type_id_fkey" FOREIGN KEY ("tenant_id", "type_id") REFERENCES "list_items"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;



-- Written by hand from here: rules Prisma cannot describe.
CREATE UNIQUE INDEX "employee_files_one_photo" ON "employee_files" ("employee_id") WHERE "kind" = 'photo';
ALTER TABLE "employee_files" ADD CONSTRAINT "employee_files_kind_check" CHECK (("kind" = 'photo' AND "type_id" IS NULL) OR ("kind" = 'document' AND "type_id" IS NOT NULL));
-- Also keep a tampered backup file from naming another path or another kind of file.
ALTER TABLE "employee_files" ADD CONSTRAINT "employee_files_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$');
ALTER TABLE "employee_files" ADD CONSTRAINT "employee_files_mime_check" CHECK ("mime" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp'));

-- The new right "See documents" for the people who already keep employee records.
UPDATE "user_sites" SET "permissions" = array_append("permissions", 'documents.view')
  WHERE 'employees.change' = ANY("permissions") AND NOT 'documents.view' = ANY("permissions");
