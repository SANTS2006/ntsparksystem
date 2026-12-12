import { describe, it, expect } from "vitest";
import { seatLabels, total, bookingRef, holdSeats, BookingError } from "../src/services/booking.js";

describe("booking helpers", () => {
  it("labels", () => expect(seatLabels(3)).toEqual(["1", "2", "3"]));
  it("money is exact integer math", () => expect(total(33333n, 3)).toBe(99999n));
  it("reference format", () => expect(bookingRef()).toMatch(/^BK[A-Z2-9]{8}$/));
  it("hold rejects when a seat is lost to a concurrent request", async () => {
    const tx: any = { tripSeat: { updateMany: async () => ({ count: 1 }) } };
    await expect(holdSeats(tx, "t", "trip", ["1", "2"], "b")).rejects.toBeInstanceOf(BookingError);
  });
  it("hold succeeds when every seat matched", async () => {
    const tx: any = { tripSeat: { updateMany: async () => ({ count: 2 }) } };
    await expect(holdSeats(tx, "t", "trip", ["1", "2"], "b")).resolves.toBeUndefined();
  });
});
