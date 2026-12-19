-- CreateTable
CREATE TABLE "rule_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "project_id" UUID,
    "site_id" UUID,
    "employee_id" UUID,
    "category" TEXT,
    "value" JSONB NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE,
    "rule_id" UUID,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "asked_by" TEXT NOT NULL,
    "asked_by_id" UUID NOT NULL,
    "asked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" TEXT,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "note" TEXT,

    CONSTRAINT "rule_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rule_requests_tenant_id_status_key_idx" ON "rule_requests"("tenant_id", "status", "key");

-- AddForeignKey
ALTER TABLE "rule_requests" ADD CONSTRAINT "rule_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rule_requests" ADD CONSTRAINT "rule_requests_tenant_id_project_id_fkey" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "rule_requests" ADD CONSTRAINT "rule_requests_tenant_id_site_id_fkey" FOREIGN KEY ("tenant_id", "site_id") REFERENCES "sites"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "rule_requests" ADD CONSTRAINT "rule_requests_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Written by hand from here: rules Prisma cannot describe.
ALTER TABLE "rule_requests" ADD CONSTRAINT "rule_requests_action_check" CHECK ("action" IN ('set', 'end', 'remove') AND ("action" = 'set') = ("rule_id" IS NULL));
ALTER TABLE "rule_requests" ADD CONSTRAINT "rule_requests_status_check" CHECK ("status" IN ('pending', 'approved', 'refused', 'cancelled'));
ALTER TABLE "rule_requests" ADD CONSTRAINT "rule_requests_category_check" CHECK ("category" IN ('labor', 'staff'));
ALTER TABLE "rule_requests" ADD CONSTRAINT "rule_requests_scope_check" CHECK (num_nonnulls("project_id", "site_id", "employee_id") <= 1);
-- One change waiting at a time for the same rule, place and kind of worker.
CREATE UNIQUE INDEX "rule_requests_one_waiting" ON "rule_requests" ("tenant_id", "key",
  (COALESCE("project_id", "site_id", "employee_id", '00000000-0000-0000-0000-000000000000'::uuid)), (COALESCE("category", ''))) WHERE "status" = 'pending';

-- Changes that wait live in their own table, so a rule is in force, replaced or removed.
ALTER TABLE "rules" DROP CONSTRAINT "rules_status_check";
ALTER TABLE "rules" ADD CONSTRAINT "rules_status_check" CHECK ("status" IN ('active', 'replaced', 'removed'));

-- The two settings on site transfers become rules with dates. What a company had chosen goes on; the starting values need no row.
INSERT INTO "rules" ("tenant_id", "key", "value", "before", "from_date", "status", "reason", "created_by", "created_by_id")
SELECT "tenant_id", 'transfer.approval', jsonb_build_object('how', "value"), '{"how": "always"}', CURRENT_DATE - 1, 'active', 'Moved from the company settings', 'System', '00000000-0000-0000-0000-000000000000'
FROM "company_settings" WHERE "key" = 'transferApproval' AND "value" IN ('"project"', '"never"');
INSERT INTO "rules" ("tenant_id", "key", "value", "before", "from_date", "status", "reason", "created_by", "created_by_id")
SELECT "tenant_id", 'own.transfer', '{"yes": false}', '{"yes": true}', CURRENT_DATE - 1, 'active', 'Moved from the company settings', 'System', '00000000-0000-0000-0000-000000000000'
FROM "company_settings" WHERE "key" = 'transferOwnApproval' AND "value" = '"other"';
DELETE FROM "company_settings" WHERE "key" IN ('transferApproval', 'transferOwnApproval');
