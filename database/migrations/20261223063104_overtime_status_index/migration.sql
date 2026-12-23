-- CreateIndex
CREATE INDEX "attendance_entries_tenant_id_overtime_status_idx" ON "attendance_entries"("tenant_id", "overtime_status");

