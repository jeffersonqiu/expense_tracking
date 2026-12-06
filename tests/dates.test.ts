import { describe, expect, it } from "vitest";
import { comparableWindow } from "../src/lib/dates";

// Months as the app stores them: midnight Singapore time (UTC+8).
const dec = { start: "2026-11-30T16:00:00.000Z", end: "2026-12-31T16:00:00.000Z" };
const nov = { start: "2026-10-31T16:00:00.000Z", end: "2026-11-30T16:00:00.000Z" };

describe("comparableWindow", () => {
  it("cuts last month at the same point for the month in progress", () => {
    const now = Date.parse("2026-12-07T01:40:00Z"); // 7 Dec, 9:40 am SGT
    expect(comparableWindow(dec, nov, now)).toEqual({ end: "2026-11-07T01:40:00.000Z", partialDay: 7 });
  });
  it("compares whole months once the month is over", () => {
    expect(comparableWindow(nov, { start: "2026-09-30T16:00:00.000Z", end: "2026-10-31T16:00:00.000Z" }, Date.parse("2026-12-07T01:40:00Z")))
      .toEqual({ end: "2026-10-31T16:00:00.000Z", partialDay: null });
  });
  it("never runs past the end of a shorter month", () => {
    const mar = { start: "2027-02-28T16:00:00.000Z", end: "2027-03-31T16:00:00.000Z" };
    const feb = { start: "2027-01-31T16:00:00.000Z", end: "2027-02-28T16:00:00.000Z" };
    expect(comparableWindow(mar, feb, Date.parse("2027-03-30T16:00:00Z")).end).toBe(feb.end);
  });
});
