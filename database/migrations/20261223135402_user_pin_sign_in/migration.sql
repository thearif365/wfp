-- AlterTable
ALTER TABLE "users" ADD COLUMN     "mobile" TEXT,
ADD COLUMN     "pin_hash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "users_mobile_key" ON "users"("mobile");

