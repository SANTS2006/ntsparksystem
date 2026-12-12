import { prisma } from "../db.js";

/** Highest-privilege first: the role a user lands in after sign-in when they hold several. */
export const ROLE_ORDER = ["PARK_OWNER", "PARK_ADMIN", "MANAGER", "ACCOUNTANT", "FLEET_MANAGER", "MANIFEST_OFFICER", "CASHIER", "BOOKING_OFFICER", "SUPPORT_STAFF", "CONDUCTOR", "DRIVER", "PASSENGER"];
const rank = (r: string) => { const i = ROLE_ORDER.indexOf(r); return i < 0 ? 99 : i; };
export type Space = { slug: string; name: string; role: string; logoUrl: string | null };

export async function spacesOf(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { customerActive: true, memberships: { where: { status: "ACTIVE", role: { not: "PASSENGER" }, tenant: { status: "ACTIVE" } }, select: { role: true, tenant: { select: { id: true, slug: true, name: true } } } } } });
  const logos = u?.memberships.length ? await prisma.uploadedFile.findMany({ where: { tenantId: { in: [...new Set(u.memberships.map((m) => m.tenant.id))] }, purpose: "PARK_LOGO", status: "ACTIVE" }, orderBy: { createdAt: "asc" }, select: { id: true, tenantId: true } }) : [];
  const logo = new Map(logos.map((l) => [l.tenantId, l.id])); // latest wins (asc order overwritten)
  const parks: Space[] = (u?.memberships ?? []).map((m) => ({ slug: m.tenant.slug, name: m.tenant.name, role: m.role, logoUrl: logo.get(m.tenant.id) ? `/api/v1/files/public/${logo.get(m.tenant.id)}` : null })).sort((a, b) => rank(a.role) - rank(b.role));
  return { customer: !!u?.customerActive, parks };
}
export const defaultSpace = async (userId: string) => { const s = await spacesOf(userId); return s.parks[0] ? `park:${s.parks[0].slug}:${s.parks[0].role}` : "customer"; };
