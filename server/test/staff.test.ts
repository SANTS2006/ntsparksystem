import { describe, it, expect } from "vitest";
process.env.SESSION_SECRET = "x".repeat(32); process.env.OTP_PEPPER = "y".repeat(32);
describe("staff role assignment rules", async () => {
  const { canAssign } = await import("../src/routes/staff.js");
  it("owner can create admins and cashiers", () => { expect(canAssign("PARK_OWNER", "PARK_ADMIN")).toBe(true); expect(canAssign("PARK_OWNER", "CASHIER")).toBe(true); });
  it("admin cannot create admins", () => expect(canAssign("PARK_ADMIN", "PARK_ADMIN")).toBe(false));
  it("nobody can grant ownership or platform roles", () => { for (const r of ["PARK_OWNER", "PARK_ADMIN"]) for (const t of ["PARK_OWNER", "SUPER_ADMIN", "PLATFORM_ADMIN", "PASSENGER"]) expect(canAssign(r, t)).toBe(false); });
});
