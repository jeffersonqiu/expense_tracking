import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import * as F from "./fixtures/emails";
import { processEmail, type ProcessContext } from "../src/lib/pipeline/process";
import { allocationForCategory, householdPotFor, keywordCategory } from "../src/lib/pipeline/categorize";
import { isSettleUp } from "../src/lib/server/summary";
import { lineFor, type PlanLine } from "../src/lib/plan";
import type { Decider } from "../src/lib/ai/types";

// Standing rule (CLAUDE.md "Settle-up and Interest").
describe("transfers to a partner: Settle-up and Interest", () => {
  const ctx = (ai: Decider | null): ProcessContext => ({
    ai, knowledge: async () => ({ facts: [], examples: [] }), hasHousehold: true,
    categories: ["Food", "House", "Settle-up", "Interest", "Other"],
  });
  const picks = (category: string, allocation: string): Decider => ({
    name: "fake",
    extract: async () => ({ isTransaction: false, confidence: 0 }),
    decide: async () => ({ category, categoryConfidence: 0.6, allocation: allocation as never, allocationConfidence: 0.6, pot: null, potConfidence: 0 }),
  });

  it("the alert still goes to Review as a person transfer, never auto-filed", async () => {
    const out = await processEmail(F.ocbcGooglePayPartner, ctx(null));
    expect(out.drafts[0]).toMatchObject({ kind: "spend", counterpartyType: "individual", paymentMethod: "OCBC Google Pay", amount: 300 });
    expect(out.drafts[0]!.categoryName).toBeNull();
  });

  it("Settle-up is household with its own pot, even if the AI says personal", async () => {
    const out = await processEmail(F.ocbcGooglePayPartner, ctx(picks("Settle-up", "personal")));
    expect(out.drafts[0]).toMatchObject({ categoryName: "Settle-up", allocation: "household", householdPot: "settle", tripId: null });
  });

  it("Interest is personal, even if the AI says household", async () => {
    const out = await processEmail(F.ocbcGooglePayPartner, ctx(picks("Interest", "household")));
    expect(out.drafts[0]).toMatchObject({ categoryName: "Interest", allocation: "personal", householdPot: null });
  });

  it("the category fixes the allocation on save", () => {
    expect(allocationForCategory("Settle-up", "personal", true)).toBe("household");
    expect(allocationForCategory("Settle-up", "personal", false)).toBe("personal");
    expect(allocationForCategory("Interest", "household", true)).toBe("personal");
    expect(allocationForCategory("Interest", "giving", true)).toBe("giving");
    expect(allocationForCategory("Food", "household", true)).toBe("household");
    expect(householdPotFor("Settle-up")).toBe("settle");
    expect(householdPotFor("Groceries")).toBe("allowance");
  });

  it("a settle-up never counts as household spending", () => {
    expect(isSettleUp({ allocation: "household", household_pot: "settle" })).toBe(true);
    expect(isSettleUp({ allocation: "household", household_pot: "allowance" })).toBe(false);
    expect(isSettleUp({ allocation: "personal", household_pot: null })).toBe(false);
    const lines = [{ id: "h", source: "household", period: "month", keywords: null } as unknown as PlanLine];
    expect(lineFor({ occurred_at: "", merchant: "x", value: 300, allocation: "household", category_id: null, household_pot: "settle", giving_kind: null, adhoc_bucket_id: null }, lines)).toBeNull();
    expect(lineFor({ occurred_at: "", merchant: "x", value: 300, allocation: "household", category_id: null, household_pot: "allowance", giving_kind: null, adhoc_bucket_id: null }, lines)?.id).toBe("h");
  });

  it("House insurance is household, outside the allowance (Bills pot), still spending", () => {
    expect(allocationForCategory("House insurance", "personal", true)).toBe("household");
    expect(householdPotFor("House insurance")).toBe("bills");
    expect(isSettleUp({ allocation: "household", household_pot: "bills" })).toBe(false);
    expect(keywordCategory("XYZ Home Insurance")).toBe("House insurance");
    expect(keywordCategory("Prudential B1234567")).toBe("Insurance");
  });
});
