import { describe, expect, it } from "vitest";
import { sheetRows } from "../src/lib/server/sheet";

const row = (o: Partial<Parameters<typeof sheetRows>[0][number]>) => ({
  occurred_at: "2026-12-10T04:00:00Z", merchant: "Shop", amount: 10, currency: "SGD", base_amount: 10, kind: "spend", categories: null, ...o,
});

describe("sheet rows", () => {
  it("Singapore date, base amount, refunds negative, total", () => {
    const r = sheetRows([
      row({ occurred_at: "2026-11-30T16:30:00Z", merchant: "Early", base_amount: "5.005" }),
      row({ kind: "refund", base_amount: 20, merchant: "IKEA", categories: { name: "Furniture" } }),
      row({ occurred_at: "2026-12-31T15:59:59Z", merchant: "Late", base_amount: 12.34 }),
    ]);
    expect(r.rows).toEqual([
      { date: "2026-12-01", description: "Early", category: "", cost: 5.01 },
      { date: "2026-12-10", description: "IKEA", category: "Furniture", cost: -20 },
      { date: "2026-12-31", description: "Late", category: "", cost: 12.34 },
    ]);
    expect(r.total).toBe(-2.65);
  });
  it("counts rows with no base amount instead of guessing", () => {
    const r = sheetRows([row({ base_amount: null, currency: "IDR", amount: 100000 }), row({ merchant: null })]);
    expect(r).toEqual({ rows: [{ date: "2026-12-10", description: "Spend", category: "", cost: 10 }], total: 10, noBase: 1 });
  });
});
