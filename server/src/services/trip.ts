/** Trip lifecycle. Ordinary manifest edits are allowed only while the trip is pre-departure. */
export const TRANSITIONS: Record<string, string[]> = {
  SCHEDULED: ["BOARDING", "CANCELLED", "DELAYED"],
  DELAYED: ["BOARDING", "CANCELLED"],
  BOARDING: ["READY", "CANCELLED"],
  READY: ["DEPARTED"],
  DEPARTED: ["IN_TRANSIT", "ARRIVED"],
  IN_TRANSIT: ["ARRIVED"],
  ARRIVED: ["COMPLETED"],
  COMPLETED: [], CANCELLED: [],
};
export const canTransition = (from: string, to: string) => (TRANSITIONS[from] ?? []).includes(to);
export const manifestLocked = (status: string) => ["DEPARTED", "IN_TRANSIT", "ARRIVED", "COMPLETED"].includes(status);
export const BOARDING_STATUSES = ["BOOKED", "BOARDED", "NO_SHOW", "CANCELLED"] as const;
