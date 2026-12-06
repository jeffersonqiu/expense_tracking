import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { monthsSplit, yearSplit } from "../src/lib/server/summary";

const UID = "u1";
type Row = Record<string, unknown>;

/** Minimal query builder: applies range() so paging is exercised. */
function fakeDb(rows: Row[]) {
  const calls: [number, number][] = [];
  const q = {
    select: () => q, or: () => q, eq: () => q, is: () => q, gte: () => q, lt: () => q, order: () => q,
    range: (a: number, b: number) => { calls.push([a, b]); return Promise.resolve({ data: rows.slice(a, b + 1) }); },
  };
  return { db: { from: () => q } as never, calls };
}
const spend = (occurred_at: string, base_amount: number, allocation = "personal"): Row =>
  ({ id: occurred_at, user_id: UID, occurred_at, amount: base_amount, fx_rate: 1, base_amount, kind: "spend", allocation, category_id: null, household_id: null, reimbursed_at: null, shared_shares: [] });

describe("yearSplit", () => {
  it("buckets by Singapore month", async () => {
    const { db } = fakeDb([
      spend("2026-01-31T15:59:00Z", 10), // 31 Jan 23:59 SGT
      spend("2026-01-31T16:00:00Z", 20), // 1 Feb 00:00 SGT
      spend("2026-03-05T04:00:00Z", 5, "trip"),
      spend("2026-03-06T04:00:00Z", 7, "giving"),
    ]);
    const m = await yearSplit(db, UID, null, 2026);
    expect(m[0]!.total).toBe(10);
    expect(m[1]!.total).toBe(20);
    expect(m[2]!.total).toBe(7);
    expect(m[2]!.trip).toBe(5);
  });

  it("reads past the 1000-row page", async () => {
    const rows = Array.from({ length: 1005 }, (_, i) => spend(`2026-06-10T0${i % 10}:00:00Z`, 1));
    const { db, calls } = fakeDb(rows);
    const m = await yearSplit(db, UID, null, 2026);
    expect(m[5]!.total).toBe(1005);
    expect(calls.length).toBe(2);
  });

  it("splits a window that crosses a year", async () => {
    const { db } = fakeDb([
      spend("2026-12-31T15:00:00Z", 4),   // 31 Dec 23:00 SGT
      spend("2026-12-31T16:30:00Z", 6),   // 1 Jan 00:30 SGT
      spend("2027-02-10T04:00:00Z", 1),
    ]);
    const m = await monthsSplit(db, UID, null, "2026-11", "2027-02");
    expect([...m.keys()]).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(m.get("2026-12")!.total).toBe(4);
    expect(m.get("2027-01")!.total).toBe(6);
    expect(m.get("2027-02")!.total).toBe(1);
  });
});
