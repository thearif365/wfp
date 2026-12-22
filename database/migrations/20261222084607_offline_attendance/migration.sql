-- AlterTable
ALTER TABLE "attendance_corrections" ADD COLUMN     "from_phone" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "offline_sends" (
    "tenant_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "category" TEXT NOT NULL,
    "made_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" JSONB NOT NULL,

    CONSTRAINT "offline_sends_pkey" PRIMARY KEY ("tenant_id","id")
);

-- CreateIndex
CREATE INDEX "offline_sends_tenant_id_received_at_idx" ON "offline_sends"("tenant_id", "received_at");

-- AddForeignKey
ALTER TABLE "offline_sends" ADD CONSTRAINT "offline_sends_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

