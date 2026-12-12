/** Pure cash-drawer maths (BigInt minor units). */
export const expectedCash = (openingFloat: bigint, cashSales: bigint, cashRefunds: bigint): bigint => openingFloat + cashSales - cashRefunds;
export const discrepancy = (actual: bigint, expected: bigint): bigint => actual - expected;
export const shiftStatusAfterClose = (d: bigint) => (d === 0n ? "CLOSED" : "NEEDS_REVIEW");

/** Cashiers may discount up to 10% of the gross; managers/admins up to 100%. Never negative or above gross. */
export const cappedDiscount = (gross: bigint, discount: bigint, role: string): boolean => discount >= 0n && discount <= gross && (role === "CASHIER" ? discount * 10n <= gross : true);
