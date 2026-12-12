import { describe, it, expect } from "vitest";
import { can } from "../src/middleware/auth.js";
describe("refund permissions", () => {
  it("managers/admins/accountants can view the refund desk; cashiers cannot", () => { for (const r of ["MANAGER", "PARK_ADMIN", "ACCOUNTANT", "PARK_OWNER"]) expect(can(r, "refund.view")).toBe(true); expect(can("CASHIER", "refund.view")).toBe(false); });
  it("only managers/admins/owners request; accountants confirm but cannot request", () => { expect(can("ACCOUNTANT", "refund.approve")).toBe(false); expect(can("ACCOUNTANT", "ledger.view")).toBe(true); expect(can("MANAGER", "refund.approve")).toBe(true); });
});
