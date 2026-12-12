import { z } from "zod";

/** Row-major grid; a string is a seat label, null is an aisle/blank cell. */
export type Layout = { cols: number; cells: (string | null)[] };
export const layoutSchema = z.object({
  cols: z.number().int().min(2).max(6),
  cells: z.array(z.string().trim().regex(/^[A-Za-z0-9]{1,4}$/, "Seat labels are 1–4 letters/digits").nullable()).min(2).max(180),
}).superRefine((l, ctx) => {
  if (l.cells.length % l.cols !== 0) ctx.addIssue({ code: "custom", message: "Grid must be full rows" });
  const labels = l.cells.filter((c): c is string => c !== null).map((c) => c.toUpperCase());
  if (labels.length < 1 || labels.length > 100) ctx.addIssue({ code: "custom", message: "Between 1 and 100 seats" });
  if (new Set(labels).size !== labels.length) ctx.addIssue({ code: "custom", message: "Seat labels must be unique" });
});
export const normalise = (l: Layout): Layout => ({ cols: l.cols, cells: l.cells.map((c) => (c === null ? null : c.toUpperCase())) });
export const labelsOf = (l: Layout): string[] => l.cells.filter((c): c is string => c !== null);
/** Used when a vehicle has no custom layout: 4 per row, numbered (matches the previous behaviour). */
export const defaultLayout = (n: number): Layout => { const cols = 4, rows = Math.ceil(n / cols); return { cols, cells: Array.from({ length: rows * cols }, (_, i) => (i < n ? String(i + 1) : null)) }; };
export const parseLayout = (j: unknown, fallbackCapacity: number): Layout => { const r = layoutSchema.safeParse(j); return r.success ? normalise(r.data) : defaultLayout(fallbackCapacity); };
