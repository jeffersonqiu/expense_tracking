import { describe, expect, it } from "vitest";
import { lineFor, planRows, type PlanLine, type PlanTxn } from "../src/lib/plan";

const L = (o: Partial<PlanLine>): PlanLine => ({ id: o.name ?? "x", grp: "G", name: "x", amount: 0, source: "none", period: "month", keywords: null, sort_order: 0, ...o });
const T = (o: Partial<PlanTxn>): PlanTxn => ({ occurred_at: "2026-11-10T00:00:00Z", merchant: "Shop", value: 10, allocation: "personal", category_id: null, household_pot: null, giving_kind: null, adhoc_bucket_id: null, ...o });

const lines = [
  L({ name: "Allowance", source: "personal", amount: 1000, sort_order: 1 }),
  L({ name: "Gym", source: "personal:cat:gym", amount: 100, sort_order: 2 }),
  L({ name: "Mortgage", source: "household:bills", amount: 300, sort_order: 3 }),
  L({ name: "Utilities", source: "household:bills", amount: 150, sort_order: 4 }),
  L({ name: "Parents", source: "giving:parents", amount: 800, sort_order: 5 }),
  L({ name: "Holiday", source: "trip", amount: 1200, period: "year", sort_order: 6 }),
  L({ name: "AXA", keywords: "axa", amount: 300, sort_order: 7 }),
];

describe("plan", () => {
  it("matches the most specific line, keywords first", () => {
    expect(lineFor(T({ category_id: "gym" }), lines)?.name).toBe("Gym");
    expect(lineFor(T({ category_id: "food" }), lines)?.name).toBe("Allowance");
    expect(lineFor(T({ merchant: "AXA Insurance", category_id: "gym" }), lines)?.name).toBe("AXA");
    expect(lineFor(T({ allocation: "giving", giving_kind: "regular" }), lines)).toBeNull();
    expect(lineFor(T({ allocation: "work" }), lines)).toBeNull();
  });

  it("totals month and year to date, merging lines with one source", () => {
    const p = planRows(lines, [
      T({ value: 50 }),
      T({ value: 70, occurred_at: "2026-10-05T00:00:00Z" }),           // last month: not in a monthly line
      T({ allocation: "trip", value: 900, occurred_at: "2026-03-01T00:00:00Z" }),
      T({ allocation: "household", household_pot: "bills", value: 400 }),
      T({ allocation: "giving", giving_kind: "regular", value: 20 }),  // no line
    ], "2026-11-01T00:00:00Z");
    const by = new Map(p.rows.map((r) => [r.name, r]));
    expect(by.get("Allowance")!.actual).toBe(50);
    expect(by.get("Mortgage + Utilities")).toMatchObject({ actual: 400, budget: 450 });
    expect(by.get("Holiday")).toMatchObject({ actual: 900, budget: 14400 });
    expect(p.unplanned).toBe(20);
    expect(p.monthBudget).toBe(1000 + 100 + 450 + 800 + 300);
    expect(p.monthActual).toBe(450);
  });

  it("budget rows plus unbudgeted equal the month's monthly spending", () => {
    const p = planRows(lines, [
      T({ value: 50 }),                                                   // Allowance
      T({ merchant: "AXA Insurance", value: 300 }),                       // AXA (monthly keyword line)
      T({ allocation: "trip", merchant: "AXA travel cover", value: 40 }), // trip: never in a monthly line
      T({ allocation: "household", household_pot: "bills", value: 400 }),
      T({ allocation: "giving", giving_kind: "regular", value: 20 }),     // no line: unbudgeted
      T({ allocation: "adhoc", value: 999 }),                             // yearly, not monthly
      T({ allocation: "work", value: 77 }),                               // not spending
    ], "2026-11-01T00:00:00Z");
    const monthly = 50 + 300 + 400 + 20;
    expect(p.monthSpent).toBe(monthly);
    expect(p.unbudgeted).toBe(20);
    const monthRows = p.rows.filter((r) => r.period === "month").reduce((s, r) => s + r.actual, 0);
    expect(monthRows + p.unbudgeted).toBe(monthly);
  });
});
