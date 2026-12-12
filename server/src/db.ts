import { PrismaClient, Prisma } from "@prisma/client";

export const prisma = new PrismaClient();

/**
 * Run work inside ONE transaction with the tenant set as a transaction-local GUC
 * (set_config(..., true)). It is discarded at COMMIT/ROLLBACK, so it can never leak
 * to another request through the connection pool. RLS policies (prisma/rls.sql) read it.
 * tenantId MUST come from a verified membership, never from request input.
 */
export async function withTenant<T>(tenantId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>, isolationLevel: Prisma.TransactionIsolationLevel = Prisma.TransactionIsolationLevel.ReadCommitted): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    return fn(tx);
  }, { isolationLevel, timeout: 30_000, maxWait: 10_000 }); // generous: the database may be a network hop away
}

/** Cross-tenant READ access for authorised platform admins only (policy "platform_read" in rls.sql). Call after adminAuth. */
export async function withPlatform<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.platform', '1', true)`;
    return fn(tx);
  }, { timeout: 30_000, maxWait: 10_000 });
}

/** Tenant owning a booking/ticket, found from a globally-unique reference/token via SECURITY DEFINER helpers (RLS hides other rows). Read the data itself inside withTenant(). */
export const tenantOfBooking = async (reference: string): Promise<string | null> => (await prisma.$queryRaw<{ t: string | null }[]>`SELECT tpms_booking_tenant(${reference}) AS t`)[0]?.t ?? null;
export const tenantOfTicket = async (token: string): Promise<string | null> => (await prisma.$queryRaw<{ t: string | null }[]>`SELECT tpms_ticket_tenant(${token}) AS t`)[0]?.t ?? null;
export const tenantsOfUserBookings = async (userId: string): Promise<string[]> => (await prisma.$queryRaw<{ t: string }[]>`SELECT tpms_user_booking_tenants(${userId}::uuid) AS t`).map((r) => r.t);
export const dueScheduleRefs = async (now: Date) => prisma.$queryRaw<{ id: string; tenantId: string }[]>`SELECT id, "tenantId" FROM tpms_due_schedules(${now}::timestamp)`;
