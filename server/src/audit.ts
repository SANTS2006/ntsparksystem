import { prisma } from "./db.js";

// Never pass passwords, OTPs, tokens or card data in meta.
export async function audit(action: string, o: { tenantId?: string; actorId?: string; resource?: string; ip?: string; meta?: object } = {}) {
  try {
    await prisma.auditLog.create({ data: { action, tenantId: o.tenantId, actorId: o.actorId, resource: o.resource, ip: o.ip, meta: o.meta as any } });
  } catch (e) {
    console.error("audit write failed", action);
  }
}
