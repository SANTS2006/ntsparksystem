-- Narrow cross-tenant lookups for flows that start from a globally-unique secret/identifier (booking reference,
-- ticket token, the signed-in user, due schedules). SECURITY DEFINER = runs as the owner (bypasses RLS) but returns
-- ONLY a tenant id: all real data is then read inside withTenant(), under RLS. Idempotent.
CREATE OR REPLACE FUNCTION tpms_booking_tenant(ref text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT "tenantId" FROM "Booking" WHERE reference = ref LIMIT 1 $$;
CREATE OR REPLACE FUNCTION tpms_ticket_tenant(token text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT "tenantId" FROM "Ticket" WHERE "verifyToken" = token LIMIT 1 $$;
CREATE OR REPLACE FUNCTION tpms_user_booking_tenants(uid uuid) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT DISTINCT "tenantId" FROM "Booking" WHERE "userId" = uid $$;
CREATE OR REPLACE FUNCTION tpms_due_schedules(ts timestamp) RETURNS TABLE(id uuid, "tenantId" uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT s.id, s."tenantId" FROM "ReportSchedule" s WHERE s.active AND s."nextRunAt" <= ts ORDER BY s."nextRunAt" LIMIT 20 $$;
REVOKE ALL ON FUNCTION tpms_booking_tenant(text), tpms_ticket_tenant(text), tpms_user_booking_tenants(uuid), tpms_due_schedules(timestamp) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tpms_booking_tenant(text), tpms_ticket_tenant(text), tpms_user_booking_tenants(uuid), tpms_due_schedules(timestamp) TO tpms_app;
