import { describe, expect, it } from "vitest";
import { isWiseTopUpEmail, pickTopUp, pickTransfer, type Leg } from "../src/lib/pipeline/wise";
import { runParsers } from "../src/lib/pipeline/parsers";
import { processEmail, type ProcessContext } from "../src/lib/pipeline/process";
import type { Decider, TripOption } from "../src/lib/ai/types";
import * as F from "./fixtures/emails";

const L = (p: Partial<Leg> & Pick<Leg, "id" | "occurredAt" | "amount" | "currency">): Leg => ({
  merchantKey: "wise", merchantRaw: "WISE ASIA-PACIFIC PTE. LTD.", paymentMethod: "UOB PayNow a/c 0856", status: "pending", duplicateOf: null, ...p,
});
const T = (p: Partial<Leg> & Pick<Leg, "id" | "occurredAt" | "amount" | "currency">): Leg =>
  L({ merchantKey: "wise to siti rahma", merchantRaw: "Wise to Siti Rahma", paymentMethod: "Wise", ...p });

describe("wise: transfer + bank top-up are one spend", () => {
  it("matches the top-up with the same SGD amount", () => {
    const tr = T({ id: "t", occurredAt: "2026-11-28T05:00:12Z", amount: 4.47, currency: "SGD" });
    const legs = [
      L({ id: "a", occurredAt: "2026-11-28T04:59:30Z", amount: 4.47, currency: "SGD" }),
      L({ id: "b", occurredAt: "2026-11-28T05:01:00Z", amount: 14.05, currency: "SGD" }),
    ];
    expect(pickTopUp(tr, legs)?.id).toBe("a");
  });
  it("when the Wise email only shows what arrived (IDR), takes the only top-up nearby", () => {
    const tr = T({ id: "t", occurredAt: "2026-11-28T05:00:12Z", amount: 50000, currency: "IDR" });
    expect(pickTopUp(tr, [L({ id: "a", occurredAt: "2026-11-28T04:59:30Z", amount: 4.47, currency: "SGD" })])?.id).toBe("a");
  });
  it("doesn't guess between two top-ups when the Wise email has no SGD amount", () => {
    const tr = T({ id: "t", occurredAt: "2026-11-28T05:00:12Z", amount: 50000, currency: "IDR" });
    const legs = [
      L({ id: "a", occurredAt: "2026-11-28T04:59:30Z", amount: 4.47, currency: "SGD" }),
      L({ id: "b", occurredAt: "2026-11-28T05:01:00Z", amount: 14.05, currency: "SGD" }),
    ];
    expect(pickTopUp(tr, legs)).toBeNull();
  });
  it("ignores top-ups far apart in time, other merchants, and ones already merged", () => {
    const tr = T({ id: "t", occurredAt: "2026-11-28T05:00:12Z", amount: 4.47, currency: "SGD" });
    expect(pickTopUp(tr, [
      L({ id: "late", occurredAt: "2026-11-28T07:00:00Z", amount: 4.47, currency: "SGD" }),
      L({ id: "other", occurredAt: "2026-11-28T05:00:00Z", amount: 4.47, currency: "SGD", merchantKey: "tada", merchantRaw: "TADA" }),
      L({ id: "done", occurredAt: "2026-11-28T05:00:00Z", amount: 4.47, currency: "SGD", duplicateOf: "x" }),
    ])).toBeNull();
  });
  it("finds the transfer when the bank alert arrives second", () => {
    const top = L({ id: "a", occurredAt: "2026-11-28T05:00:40Z", amount: 4.47, currency: "SGD" });
    const tr = T({ id: "t", occurredAt: "2026-11-28T05:00:12Z", amount: 4.47, currency: "SGD" });
    const merged = T({ id: "m", occurredAt: "2026-11-28T05:00:20Z", amount: 4.47, currency: "SGD", paymentMethod: "UOB PayNow a/c 0856 → Wise" });
    expect(pickTransfer(top, [tr, merged])?.id).toBe("t");
  });
});

describe("Wise card spends and balance top-ups", () => {
  const base = { messageId: "w", from: "Wise <noreply@wise.com>", date: "2026-12-05T07:49:05Z", labels: [] };
  it("a Wise card spend is the spending", () => {
    const r = runParsers({ ...base, subject: "85,000 IDR spent at Pitch", text: "| Hello Jefferson, |\n| # You spent 85,000 IDR at Pitch. |\n| This transaction was made at 15:49 (GMT+08:00) on 5 December 2026. |" });
    expect(r.type === "transaction" && r.txns[0]).toMatchObject({ amount: 85000, currency: "IDR", merchantRaw: "Pitch", kind: "spend", paymentMethod: "Wise card" });
  });
  it("adding money to the Wise balance is not a spend", () => {
    const r = runParsers({ ...base, subject: "Money added to your account", text: "| You added 1,000,000 IDR to your account. |" });
    expect(r).toEqual({ type: "ignored", parser: "wise", reason: "balance top-up" });
  });
});

// Standing rule (CLAUDE.md "Wise"): a bank payment into Wise is never spending.
describe("Wise top-ups are transfers on every path", () => {
  const ctx = (ai: Decider | null = null): ProcessContext => ({
    ai, knowledge: async () => ({ facts: [], examples: [] }), hasHousehold: false, categories: ["Food", "Shopping", "Other"],
    trips: [{ id: "it", name: "Trip", start: "2026-12-16", end: "2026-12-28", kind: "personal" }],
  });
  const tripAi: Decider = {
    name: "fake",
    extract: async () => ({ isTransaction: true, confidence: 0.9, amount: 500, currency: "SGD", merchant: "WISE ASIA-PACIFIC PTE LTD", kind: "spend" }),
    decide: async () => ({ category: "Other", categoryConfidence: 0.8, allocation: "personal", allocationConfidence: 0.8, pot: null, potConfidence: 0, trip: "it", tripConfidence: 0.9, bucket: "daily" }),
  };

  it("the UOB PayNow to WISE ASIA-PACIFIC PT (VPA) is a transfer, in no trip, even with AI on", async () => {
    for (const ai of [null, tripAi]) {
      const out = await processEmail(F.uobPaynowWiseJar, ctx(ai));
      expect(out.drafts[0]).toMatchObject({ kind: "transfer", amount: 500, currency: "SGD", tripId: null, allocation: "personal", description: "Wise balance top-up" });
    }
  });

  it("a bank alert to Wise read by the AI (no parser) is a transfer too", async () => {
    const email = { ...F.uobPaynowWiseJar, from: "alerts@dbs.com", messageId: "dbswise", subject: "Transaction Alert", text: "Dear Customer, a payment of SGD 500.00 was made from your account ending 1111 to WISE ASIA-PACIFIC PTE LTD on 17 Dec 2026. If unauthorised, call us." };
    const out = await processEmail(email, ctx(tripAi));
    expect(out.drafts[0]).toMatchObject({ kind: "transfer", role: "rail", tripId: null });
  });

  it("all three Wise top-up emails are ignored, jar included", () => {
    for (const e of [F.wiseJarTopUp, F.wiseBalanceTopUp, F.wiseAccountTopUp]) {
      expect(runParsers(e)).toEqual({ type: "ignored", parser: "wise", reason: "balance top-up" });
      expect(isWiseTopUpEmail(e.subject, e.text)).toBe(true);
    }
    expect(runParsers(F.wiseJoinedJar)).toEqual({ type: "ignored", parser: "wise", reason: "account update" });
    expect(isWiseTopUpEmail(F.wiseJoinedJar.subject, F.wiseJoinedJar.text)).toBe(false);
  });

  it("Wise card spends from a jar stay spending, whoever made them", () => {
    const mine = runParsers(F.wiseJarSpendMine);
    expect(mine.type === "transaction" && mine.txns[0]).toMatchObject({ kind: "spend", amount: 100, currency: "EUR", merchantRaw: "Calzature Uno", paymentMethod: "Wise card", description: "Trip Pot" });
    const other = runParsers(F.wiseJarSpendOther);
    expect(other.type === "transaction" && other.txns[0]).toMatchObject({ kind: "spend", amount: 8.6, currency: "EUR", merchantRaw: "Caffe Due", paymentMethod: "Wise card", description: "Trip Pot · by Sam Lee" });
  });

  it("a Wise transfer to someone stays spending", async () => {
    const out = await processEmail(F.wiseToFoundation, ctx());
    expect(out.drafts[0]).toMatchObject({ kind: "spend", merchantRaw: "Wise to Yayasan Contoh Harapan" });
  });

  it("a PayNow to someone else is untouched", async () => {
    const out = await processEmail(F.uobPaynowIndividual, ctx());
    expect(out.drafts[0]!.kind).toBe("spend");
  });

  it("a bank alert to Coinhako read by the AI (no parser) is a transfer, even if the AI says investment", async () => {
    const coinAi: Decider = { ...tripAi,
      extract: async () => ({ isTransaction: true, confidence: 0.9, amount: 300, currency: "SGD", merchant: "SBI COINHAKO TECHNOLOGY PTE LTD", kind: "investment" }) };
    const email = { ...F.uobPaynowWiseJar, from: "alerts@dbs.com", messageId: "dbscoin", subject: "Transaction Alert", text: "Dear Customer, a payment of SGD 300.00 was made from your account ending 1111 to SBI COINHAKO TECHNOLOGY PTE LTD on 17 Dec 2026. If unauthorised, call us." };
    const out = await processEmail(email, ctx(coinAi));
    expect(out.drafts[0]).toMatchObject({ kind: "transfer", role: "rail", tripId: null, allocation: "personal", categoryName: null, description: "Coinhako top-up" });
  });
});
