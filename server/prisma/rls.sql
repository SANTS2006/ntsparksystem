-- Run after `prisma migrate`. App connects as a NON-owner role so RLS applies.
-- CREATE ROLE tpms_app LOGIN PASSWORD '...' NOBYPASSRLS;
-- GRANT USAGE ON SCHEMA public TO tpms_app;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO tpms_app;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['Location','Vehicle','Trip','TripSeat','Booking','Ticket','Payment','LedgerEntry'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
  END LOOP;
END $$;

-- Immutable financial ledger & audit trail
REVOKE UPDATE, DELETE, TRUNCATE ON "LedgerEntry", "AuditLog", "PaymentEvent" FROM tpms_app;

-- Public read access for search/seat maps (SELECT only; writes stay tenant-scoped).
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['Location','Vehicle','Trip','TripSeat'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS public_read ON %I', t);
    EXECUTE format('CREATE POLICY public_read ON %I FOR SELECT USING (true)', t);
  END LOOP;
END $$;

ALTER TABLE "CashierShift" ENABLE ROW LEVEL SECURITY; ALTER TABLE "CashierShift" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Refund" ENABLE ROW LEVEL SECURITY; ALTER TABLE "Refund" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "CashierShift"; DROP POLICY IF EXISTS tenant_isolation ON "Refund";
CREATE POLICY tenant_isolation ON "CashierShift" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_isolation ON "Refund" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
-- One OPEN shift per cashier, enforced by the database (Prisma cannot express partial unique indexes).
CREATE UNIQUE INDEX IF NOT EXISTS one_open_shift_per_cashier ON "CashierShift" ("tenantId", "cashierId") WHERE "closedAt" IS NULL;
REVOKE DELETE ON "CashierShift", "Refund", "Payment" FROM tpms_app;

ALTER TABLE "CargoItem" ENABLE ROW LEVEL SECURITY; ALTER TABLE "CargoItem" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "CargoItem";
CREATE POLICY tenant_isolation ON "CargoItem" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
REVOKE DELETE ON "CargoItem" FROM tpms_app;

ALTER TABLE "TripStaff" ENABLE ROW LEVEL SECURITY; ALTER TABLE "TripStaff" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "TripStaff";
CREATE POLICY tenant_isolation ON "TripStaff" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['Incident','Expense','ReportSchedule','TripStaff','VehicleMaintenance','StaffProfile','ReconciliationRun','ReconciliationItem'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
  END LOOP;
END $$;
REVOKE UPDATE, DELETE ON "Expense", "Incident" FROM tpms_app;

-- Cross-tenant READ for authorised platform admins (set via withPlatform(); never set by tenant routes).
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['Booking','Payment','Refund','Trip','Vehicle','LedgerEntry'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS platform_read ON %I', t);
    EXECUTE format($p$CREATE POLICY platform_read ON %I FOR SELECT USING (current_setting('app.platform', true) = '1')$p$, t);
  END LOOP;
END $$;
ALTER TABLE "Refund" ENABLE ROW LEVEL SECURITY;

REVOKE UPDATE, DELETE ON "VehicleMaintenance" FROM tpms_app;
REVOKE DELETE ON "ReconciliationRun", "ReconciliationItem" FROM tpms_app;

-- PaymentEvent is append-only except for the processing marker (payload stays immutable).
GRANT UPDATE ("processedAt") ON "PaymentEvent" TO tpms_app;

-- Notifications (per-user, app-scoped) and feedback (tenant-scoped; tenantId NULL = platform-level feedback)
GRANT SELECT, INSERT, UPDATE, DELETE ON "Notification", "Feedback" TO tpms_app;
ALTER TABLE "Feedback" ENABLE ROW LEVEL SECURITY; ALTER TABLE "Feedback" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS feedback_tenant ON "Feedback"; DROP POLICY IF EXISTS feedback_insert ON "Feedback"; DROP POLICY IF EXISTS feedback_platform ON "Feedback";
CREATE POLICY feedback_tenant ON "Feedback" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY feedback_insert ON "Feedback" FOR INSERT WITH CHECK (true);
CREATE POLICY feedback_platform ON "Feedback" USING (current_setting('app.platform', true) = '1') WITH CHECK (current_setting('app.platform', true) = '1');
