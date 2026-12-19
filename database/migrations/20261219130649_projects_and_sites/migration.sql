-- AlterTable
ALTER TABLE "sites" ADD COLUMN     "description" TEXT,
ADD COLUMN     "end_date" DATE,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'site',
ADD COLUMN     "project_id" UUID,
ADD COLUMN     "start_date" DATE;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "new_sites" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status_id" UUID NOT NULL,
    "start_date" DATE,
    "end_date" DATE,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_people" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "user_id" UUID,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "from_date" DATE NOT NULL,
    "to_date" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_people_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "projects_tenant_id_code_key" ON "projects"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "projects_tenant_id_id_key" ON "projects"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "site_people_tenant_id_site_id_idx" ON "site_people"("tenant_id", "site_id");

-- CreateIndex
CREATE INDEX "site_people_tenant_id_user_id_idx" ON "site_people"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sites_tenant_id_id_key" ON "sites"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "users_tenant_id_id_key" ON "users"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "list_items_tenant_id_id_key" ON "list_items"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_tenant_id_status_id_fkey" FOREIGN KEY ("tenant_id", "status_id") REFERENCES "list_items"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sites" ADD CONSTRAINT "sites_tenant_id_project_id_fkey" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "site_people" ADD CONSTRAINT "site_people_tenant_id_site_id_fkey" FOREIGN KEY ("tenant_id", "site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_people" ADD CONSTRAINT "site_people_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Written by hand from here: existing companies, and rules Prisma cannot describe.

-- The Head Office of each company: the site with code HO, or else its first site.
UPDATE "sites" SET "kind" = 'head_office' WHERE "id" IN (
  SELECT DISTINCT ON ("tenant_id") "id" FROM "sites" ORDER BY "tenant_id", ("code" = 'HO') DESC, "created_at", "code"
);

-- Sites made before projects existed go into a project called "General".
INSERT INTO "list_items" ("tenant_id", "kind", "code", "name", "sort")
  SELECT DISTINCT "tenant_id", 'project_status', 'ACTIVE', 'Active', 1 FROM "sites" WHERE "kind" = 'site'
  ON CONFLICT ("tenant_id", "kind", "code") DO NOTHING;
INSERT INTO "projects" ("tenant_id", "code", "name", "status_id")
  SELECT DISTINCT s."tenant_id", 'GENERAL', 'General', l."id" FROM "sites" s
  JOIN "list_items" l ON l."tenant_id" = s."tenant_id" AND l."kind" = 'project_status' AND l."code" = 'ACTIVE'
  WHERE s."kind" = 'site';
UPDATE "sites" s SET "project_id" = p."id" FROM "projects" p
  WHERE p."tenant_id" = s."tenant_id" AND p."code" = 'GENERAL' AND s."kind" = 'site';

-- Projects and sites are part of every company.
UPDATE "companies" SET "enabled_modules" = array_prepend('projects', "enabled_modules") WHERE NOT ('projects' = ANY ("enabled_modules"));

CREATE UNIQUE INDEX "sites_one_head_office" ON "sites" ("tenant_id") WHERE "kind" = 'head_office';
ALTER TABLE "sites" ADD CONSTRAINT "sites_project_check"
  CHECK (("kind" = 'head_office' AND "project_id" IS NULL) OR ("kind" = 'site' AND "project_id" IS NOT NULL));
ALTER TABLE "sites" ADD CONSTRAINT "sites_dates_check" CHECK ("end_date" >= "start_date");
ALTER TABLE "projects" ADD CONSTRAINT "projects_dates_check" CHECK ("end_date" >= "start_date");
ALTER TABLE "site_people" ADD CONSTRAINT "site_people_dates_check" CHECK ("to_date" >= "from_date");
ALTER TABLE "site_people" ADD CONSTRAINT "site_people_role_check" CHECK ("role" IN ('manager', 'supervisor', 'timekeeper'));
