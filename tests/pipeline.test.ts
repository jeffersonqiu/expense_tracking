import { describe, expect, it } from "vitest";
import * as F from "./fixtures/emails";
import { runParsers } from "../src/lib/pipeline/parsers";
import { processEmail, type ProcessContext } from "../src/lib/pipeline/process";
import { findDuplicate, findSplit, last4Of } from "../src/lib/pipeline/dedupe";
import { merchantKey, keywordCategory, isPaymentProcessor } from "../src/lib/pipeline/categorize";
import { amountAppearsIn, compactBody, labelledAmount, parseAmountFor, parseSgtDate, senderName } from "../src/lib/pipeline/text";
import type { Decider } from "../src/lib/ai/types";

function txn(email: Parameters<typeof runParsers>[0]) {
  const r = runParsers(email);
  if (r.type !== "transaction") throw new Error(`expected transaction, got ${JSON.stringify(r)}`);
  return r.txns[0]!;
}

describe("parsers", () => {
  it("UOB PayNow to an individual", () => {
    const t = txn(F.uobPaynowIndividual);
    expect(t).toMatchObject({ amount: 16.6, currency: "SGD", kind: "spend", counterpartyType: "individual", role: "rail" });
    expect(t.occurredAt).toBe("2026-11-15T01:12:00.000Z");
  });

  it("UOB PayNow to a business (UEN)", () => {
    const t = txn(F.uobPaynowBusiness);
    expect(t).toMatchObject({ amount: 14, merchantRaw: "Qashier-85 Jp Kr cui", counterpartyType: "business" });
  });

  it("ignores UOB 'transfer is successful' confirmations, reversals and statements", () => {
    for (const e of [F.uobPaynowSuccess, F.uobStatement]) {
      expect(runParsers(e).type).toBe("ignored");
    }
  });

  it("UOB card alert", () => {
    expect(txn(F.uobCard)).toMatchObject({ amount: 4490, merchantRaw: "GAIN CITY-FUNAN MAIN", paymentMethod: "UOB card 1234" });
  });

  it("UOB refund is a refund dated on the refund day", () => {
    const t = txn(F.uobRefund);
    expect(t).toMatchObject({ amount: 49.7, kind: "refund", merchantRaw: "IKEA" });
    expect(t.occurredAt.startsWith("2026-11-08")).toBe(true);
  });

  it("OCBC Google Pay transfer", () => {
    const t = txn(F.ocbcGooglePay);
    expect(t).toMatchObject({ amount: 13.5, counterpartyType: "individual", paymentMethod: "OCBC Google Pay" });
    expect(t.occurredAt).toBe("2026-11-15T03:59:00.000Z");
  });

  it("TADA receipt", () => {
    const t = txn(F.tadaReceipt);
    expect(t).toMatchObject({ amount: 13.5, merchantRaw: "TADA", role: "receipt", categoryHint: "Transport", paymentMethod: "TADA Cash" });
    expect(t.occurredAt).toBe("2026-11-15T03:59:00.000Z");
  });

  it("Grab ride receipt", () => {
    expect(txn(F.grabRide)).toMatchObject({ amount: 21.4, currency: "SGD", categoryHint: "Transport", paymentMethod: "card 1234" });
  });

  it("Shopee payment confirmed, delivery ignored", () => {
    expect(txn(F.shopeePayment)).toMatchObject({ amount: 12.89, merchantRaw: "Shopee - uf_technology", paymentMethod: "Shopee SPayLater" });
    expect(runParsers(F.shopeeDelivered).type).toBe("ignored");
  });

  it("Stripe receipt in IDR", () => {
    expect(txn(F.stripeIdr)).toMatchObject({ amount: 294500, currency: "IDR", merchantRaw: "Grok xAI" });
  });

  it("SIMBA bill with whole-dollar amount", () => {
    expect(txn(F.simbaBill)).toMatchObject({ amount: 10, currency: "SGD", categoryHint: "Bills" });
  });

  it("Coinhako buy is an investment", () => {
    expect(txn(F.coinhakoBuy)).toMatchObject({ amount: 50, kind: "investment", description: "Buy 0.00059814 BTC" });
  });
});

describe("helpers", () => {
  it("parses SGT dates", () => {
    expect(parseSgtDate("15 Nov 26", "9:12AM")).toBe("2026-11-15T01:12:00.000Z");
    expect(parseSgtDate("03/11/26")).toBe("2026-11-03T04:00:00.000Z");
    expect(parseSgtDate("15-Nov-2026", "12:00 AM")).toBe("2026-11-14T16:00:00.000Z");
  });

  it("checks amounts appear verbatim", () => {
    expect(amountAppearsIn("Total charged: S$8.40.", 8.4)).toBe(true);
    expect(amountAppearsIn("Rp294,500.00", 294500)).toBe(true);
    expect(amountAppearsIn("Total charged: S$8.40.", 84)).toBe(false);
    expect(amountAppearsIn("Total 18.40", 8.4)).toBe(false);
  });

  it("normalises merchants and applies keyword categories", () => {
    expect(merchantKey("Grab* A-A3WKV47GWPCPAV")).toBe("grab");
    expect(merchantKey("Qashier-85 Jp Kr cui")).toBe("85 jp kr cui");
    expect(keywordCategory("HUA SHUANG KITCHEN M")).toBe("Food");
    expect(keywordCategory("SECRET FURNISHINGPTE")).toBe("House");
    expect(keywordCategory("ROYXX OX WEX YAXX")).toBeNull();
  });
});

describe("dedupe", () => {
  const receipt = { id: "r", occurredAt: "2026-11-15T03:59:00Z", amount: 13.5, currency: "SGD", role: "receipt" as const, merchantKey: "tada", status: "pending" as const };
  const rail = { occurredAt: "2026-11-15T03:59:00Z", amount: 13.5, currency: "SGD", role: "rail" as const, merchantKey: "tax lex huxx" };

  it("rail after receipt pairs with it", () => {
    expect(findDuplicate(rail, [receipt])).toEqual({ action: "merge", with: "r" });
  });
  it("receipt after a rail pairs with it", () => {
    expect(findDuplicate({ ...receipt, id: undefined }, [{ ...rail, id: "x", status: "pending" }])).toEqual({ action: "merge", with: "x" });
  });
  it("different amount or far apart is not a duplicate", () => {
    expect(findDuplicate({ ...rail, amount: 13.6 }, [receipt])).toEqual({ action: "none" });
    expect(findDuplicate({ ...rail, occurredAt: "2026-11-15T09:00:00Z" }, [receipt])).toEqual({ action: "none" });
  });
  it("receipt with a misread total still pairs with the card alert by shop name", () => {
    const alert = { id: "a", occurredAt: "2026-12-02T15:29:00Z", amount: 170, currency: "SGD", role: "rail" as const, merchantKey: "sp spotminders", status: "pending" as const };
    const shop = { occurredAt: "2026-12-02T15:33:00Z", amount: 65.68, currency: "USD", role: "receipt" as const, merchantKey: "spotminders" };
    expect(findDuplicate(shop, [alert])).toEqual({ action: "merge", with: "a" });
    expect(findDuplicate({ ...alert, id: undefined }, [{ ...shop, id: "s", status: "pending" }])).toEqual({ action: "merge", with: "s" });
    // Already paired, a different shop, or hours apart: separate spends.
    expect(findDuplicate(shop, [{ ...alert, paired: true }])).toEqual({ action: "none" });
    expect(findDuplicate({ ...shop, merchantKey: "uniqlo" }, [alert])).toEqual({ action: "none" });
    // Same shop hours apart: kept apart but flagged.
    expect(findDuplicate({ ...shop, occurredAt: "2026-12-02T18:00:00Z" }, [alert])).toEqual({ action: "likely", of: "a" });
    expect(findDuplicate({ ...shop, occurredAt: "2026-12-05T18:00:00Z" }, [alert])).toEqual({ action: "none" });
  });
});

describe("processEmail", () => {
  const NO_DECISION = { category: null, categoryConfidence: 0, allocation: null, allocationConfidence: 0, pot: null, potConfidence: 0 };
  const ctx = (ai: Decider | null = null, knowledge: ProcessContext["knowledge"] = async () => ({ facts: [], examples: [] })): ProcessContext => ({
    ai,
    knowledge,
    hasHousehold: true,
    categories: ["Food", "Transport", "Shopping", "Other"],
  });

  it("known sender becomes a categorised draft without AI", async () => {
    const out = await processEmail(F.tadaReceipt, ctx());
    expect(out.status).toBe("transaction");
    expect(out.drafts[0]).toMatchObject({ categoryName: "Transport", classifier: "rules", merchant: "TADA" });
  });

  it("AI decides category and allocation using the user's knowledge", async () => {
    let seen: { facts: string[]; examples: unknown[] } | null = null;
    const ai: Decider = {
      name: "fake",
      extract: async () => ({ isTransaction: false, confidence: 0 }),
      decide: async (input) => {
        seen = input.knowledge;
        return { category: "Food", categoryConfidence: 0.9, allocation: "work", allocationConfidence: 0.8, pot: null, potConfidence: 0 };
      },
    };
    const out = await processEmail(F.uobPaynowIndividual, ctx(ai, async () => ({
      facts: ["Weekday lunch PayNow to people is usually Food"], examples: [],
    })));
    expect(out.drafts[0]).toMatchObject({ categoryName: "Food", allocation: "work", classifier: "fake" });
    expect(out.drafts[0]!.suggestion).toMatchObject({ category: "Food", allocation: "work", source: "fake" });
    expect(seen!.facts).toEqual(["Weekday lunch PayNow to people is usually Food"]);
  });

  it("Giving: keyword fallback files a donation as Giving (ad hoc); the AI can pick the branch", async () => {
    const plain = await processEmail(F.wiseToFoundation, ctx());
    expect(plain.drafts[0]).toMatchObject({ categoryName: "Giving", allocation: "giving", givingKind: "adhoc" });
    const ai: Decider = {
      name: "fake",
      extract: async () => ({ isTransaction: false, confidence: 0 }),
      decide: async () => ({ ...NO_DECISION, category: "Other", categoryConfidence: 0.9, allocation: "giving", allocationConfidence: 0.9, givingKind: "regular", givingConfidence: 0.8 }),
    };
    const out = await processEmail(F.wiseToFoundation, ctx(ai));
    expect(out.drafts[0]).toMatchObject({ allocation: "giving", givingKind: "regular", householdPot: null, categoryName: "Giving" });
    expect(out.drafts[0]!.suggestion).toMatchObject({ allocation: "giving", pot: "regular" });
  });

  it("a personal spend the AI places in a trip becomes a Trip spend; work stays work", async () => {
    const mk = (allocation: "personal" | "work"): Decider => ({
      name: "fake",
      extract: async () => ({ isTransaction: false, confidence: 0 }),
      decide: async () => ({ ...NO_DECISION, category: "Food", categoryConfidence: 0.9, allocation, allocationConfidence: 0.8, trip: "bkk", tripConfidence: 0.8, bucket: "daily" }),
    });
    const trips = [{ id: "bkk", name: "Bangkok", start: "2026-11-10", end: "2026-11-20" }];
    const personal = await processEmail(F.uobPaynowIndividual, { ...ctx(mk("personal")), trips });
    expect(personal.drafts[0]).toMatchObject({ allocation: "trip", tripId: "bkk", tripBucket: "daily" });
    const work = await processEmail(F.uobPaynowIndividual, { ...ctx(mk("work")), trips });
    expect(work.drafts[0]).toMatchObject({ allocation: "work", tripId: "bkk" });
  });

  it("without AI, keyword rules give a fallback suggestion", async () => {
    const out = await processEmail(F.tadaReceipt, ctx());
    expect(out.drafts[0]!.suggestion).toMatchObject({ category: "Transport", allocation: "personal", source: "rules" });
  });

  it("rejects promotions and newsletters", async () => {
    expect((await processEmail(F.grabPromo, ctx())).status).toBe("ignored"); // grab parser: not a receipt
    expect((await processEmail(F.newsletter, ctx())).status).toBe("rejected");
  });

  it("unknown sender without AI goes to review", async () => {
    expect((await processEmail(F.unknownReceipt, ctx())).status).toBe("needs_review");
  });

  it("when the AI returns no amount, the labelled amount is used instead of $0", async () => {
    const ai: Decider = {
      name: "fake",
      extract: async () => ({ isTransaction: true, confidence: 0.9, kind: "spend" }),
      decide: async () => ({ ...NO_DECISION }),
    };
    const email = { ...F.ocbcTransfer, from: "receipts@unknownshop.example", subject: "Your payment", text: "Payment confirmation\n| Amount | : | SGD 42.10 |\nThank you." };
    const out = await processEmail(email, ctx(ai));
    expect(out.drafts[0]).toMatchObject({ amount: 42.1, currency: "SGD", needsManualAmount: false, merchantRaw: "unknownshop" });
  });
  // Standing rule (CLAUDE.md): a deposit into your own Coinhako account is a transfer; the BTC buys are the investment.
  it("a PayNow top-up to Coinhako is a transfer, neither spending nor investment", async () => {
    for (const ai of [null, { name: "fake", extract: async () => ({ isTransaction: false, confidence: 0 }),
      decide: async () => ({ ...NO_DECISION, category: "Invest", categoryConfidence: 0.9, allocation: "investment", allocationConfidence: 0.9 }) } as Decider]) {
      const out = await processEmail(F.uobPaynowCoinhako, ctx(ai));
      expect(out.drafts[0]).toMatchObject({ kind: "transfer", allocation: "personal", categoryName: null, amount: 2000, description: "Coinhako top-up" });
    }
    const hako = { ...F.uobPaynowCoinhako, messageId: "hako", text: F.uobPaynowCoinhako.text.replace("SBI COINHAKO TECH PL", "HAKO TECHNOLOGY PL") };
    expect((await processEmail(hako, ctx())).drafts[0]).toMatchObject({ kind: "transfer", merchantRaw: "HAKO TECHNOLOGY PL" });
  });
  it("Coinhako's BTC buy from its wallet stays an investment", async () => {
    const out = await processEmail(F.coinhakoBuy, ctx());
    expect(out.drafts[0]).toMatchObject({ kind: "investment", paymentMethod: "Coinhako Wallet" });
  });

  it("keeps the AI's category ranking for quick picks", async () => {
    const ai: Decider = {
      name: "fake",
      extract: async () => ({ isTransaction: false, confidence: 0 }),
      decide: async () => ({ ...NO_DECISION, category: "Food", categoryConfidence: 0.6, allocation: "personal", allocationConfidence: 0.8, categoryRanks: ["Food", "Groceries", "Shopping"] }),
    };
    const out = await processEmail(F.uobPaynowIndividual, ctx(ai));
    expect(out.drafts[0]!.suggestion).toMatchObject({ category: "Food", ranks: ["Food", "Groceries", "Shopping"] });
  });

  it("unknown sender with AI; invented amounts are flagged", async () => {
    const ai: Decider = {
      name: "fake",
      extract: async () => ({ isTransaction: true, confidence: 0.9, amount: 9.99, currency: "SGD", merchant: "Some Cafe", kind: "spend" }),
      decide: async () => ({ ...NO_DECISION, category: "Food", categoryConfidence: 0.8, allocation: "personal", allocationConfidence: 0.7 }),
    };
    const out = await processEmail(F.unknownReceipt, ctx(ai));
    // An amount the AI made up is replaced by the one the email labels ("Total charged: S$8.40").
    expect(out.drafts[0]).toMatchObject({ merchant: "Some Cafe", amount: 8.4, needsManualAmount: false, categoryName: "Food" });

    const honest: Decider = { ...ai, extract: async () => ({ isTransaction: true, confidence: 0.9, amount: 8.4, currency: "SGD", merchant: "Some Cafe" }) };
    expect((await processEmail(F.unknownReceipt, ctx(honest))).drafts[0]!.needsManualAmount).toBe(false);
  });
});

describe("household utilities", () => {
  it("recognises Singapore utilities but not mobile plans", async () => {
    const { isHouseholdUtility } = await import("../src/lib/pipeline/categorize");
    expect(isHouseholdUtility("Pacificlight Energy")).toBe(true);
    expect(isHouseholdUtility("SP Services Ltd")).toBe(true);
    expect(isHouseholdUtility("TOWN COUNCIL - TC S&CC")).toBe(true);
    expect(isHouseholdUtility("SIMBA Telecom")).toBe(false);
    expect(isHouseholdUtility("Grab (ride)")).toBe(false);
  });

  it("new utility emails arrive pre-filed as Household -> Bills", async () => {
    const out = await processEmail(
      { ...F.uobCard, messageId: "u1", text: F.uobCard.text.replace("GAIN CITY-FUNAN MAIN", "PACIFICLIGHT ENERGY") },
      { ai: null, knowledge: async () => ({ facts: [], examples: [] }), categories: ["Bills", "Other"], hasHousehold: true },
    );
    expect(out.drafts[0]).toMatchObject({ allocation: "household", householdPot: "bills", categoryName: "Bills" });
  });
});

describe("hotels", () => {
  it("hotels and stays go to Hotels, flights are Transport", () => {
    expect(keywordCategory("THE RITZ CARLTON JKT O JAKARTA SLT")).toBe("Hotels");
    expect(keywordCategory("Marriott Bonvoy")).toBe("Hotels");
    expect(keywordCategory("AIRBNB * HM8XYZ")).toBe("Hotels");
    expect(keywordCategory("Singapore Airlines")).toBe("Transport");
  });
});

describe("wise", () => {
  it("reads a transfer: amount paid (fee included), recipient, what arrived", () => {
    expect(txn(F.wiseToFoundation)).toMatchObject({
      amount: 99.3, currency: "SGD", kind: "spend", merchantRaw: "Wise to Yayasan Contoh Harapan",
      counterpartyType: "business", paymentMethod: "Wise", description: "Received 1,395,000 IDR · Wise #1111111111",
    });
    expect(txn(F.wiseToPerson)).toMatchObject({ amount: 300000, currency: "IDR", merchantRaw: "Wise to Budi Santoso", counterpartyType: "individual" });
  });
  it("reads the plain-text Wise email the Gmail connector actually receives", () => {
    expect(txn(F.wisePlain)).toMatchObject({
      amount: 4.47, currency: "SGD", merchantRaw: "Wise to Siti Rahma", counterpartyType: "individual",
      description: "Received 50,000 IDR · Wise #4444444444", role: "receipt",
    });
  });
  it("without the paid amount, falls back to what arrived", () => {
    expect(txn(F.wisePlainNoDetails)).toMatchObject({ amount: 50000, currency: "IDR", merchantRaw: "Wise to Siti Rahma", description: "Received 50,000 IDR · Wise #4444444444" });
  });
  it("a transfer to your own account comes in for review with what arrived", () => {
    expect(txn(F.wiseToSelf)).toMatchObject({ kind: "spend", merchantRaw: "Wise to own account", amount: 639.54, description: "Received 9,057,500 IDR · Wise #3333333333" });
  });
  it("a Wise transfer and the UOB PayNow that funded it are one spend", () => {
    const wise = txn(F.wiseToFoundation);
    expect(wise.role).toBe("receipt");
    const uob = { id: "u1", occurredAt: "2026-11-28T05:18:00Z", amount: 99.3, currency: "SGD", role: "rail" as const, merchantKey: "wise", status: "pending" as const };
    expect(findDuplicate({ occurredAt: wise.occurredAt, amount: wise.amount, currency: wise.currency, role: wise.role, merchantKey: "wise to yayasan contoh harapan" }, [uob]))
      .toEqual({ action: "merge", with: "u1" });
  });
  it("status updates are ignored", () => {
    expect(runParsers(F.wisePaused).type).toBe("ignored");
  });
});

describe("compactBody", () => {
  it("keeps the amount within what the AI reads when an email is padded", () => {
    const padded = " Wise.\n" + "| |\n\n\u200b\u00a0".repeat(1500) + "| Amount: 4.47 SGD Wise fee: 0.95 SGD |";
    expect(padded.slice(0, 6000)).not.toContain("Amount:");
    expect(compactBody(padded).slice(0, 6000)).toContain("Amount: 4.47 SGD");
  });
});

describe("card bill payments", () => {
  it("UOB bill payment to a card is a card payment, not spending", () => {
    expect(txn(F.uobBillToCard)).toMatchObject({ kind: "card_payment", amount: 2377.83, merchantRaw: "UOB Cards ••2222", paymentMethod: "UOB a/c 1111" });
    expect(txn(F.uobBillToHsbc)).toMatchObject({ kind: "card_payment", amount: 499.36, merchantRaw: "HSBC CC ••2222" });
  });
  it("a bill payment to anything else stays a spend", () => {
    expect(txn(F.uobBillToUtility)).toMatchObject({ kind: "spend", amount: 86, merchantRaw: "Town Council" });
  });
  it("UOB funds transfer to a Citibank card account is a card payment; to another bank, a transfer", () => {
    expect(txn(F.uobTransferToCiti)).toMatchObject({ kind: "card_payment", amount: 760.7, merchantRaw: "CITIBANK ••3333", occurredAt: "2026-11-28T05:09:00.000Z" });
    expect(txn(F.uobTransferOwn)).toMatchObject({ kind: "transfer", amount: 1500, merchantRaw: "OCBC ••4444" });
    expect(runParsers(F.uobFastOk).type).toBe("ignored");
  });
  it("Citi 'payment received' gives the amount and card; it pairs with the UOB transfer", () => {
    const citi = txn(F.citiPaymentReceived);
    expect(citi).toMatchObject({ kind: "card_payment", amount: 760.7, currency: "SGD", merchantRaw: "Citi Cash Back+ Card ••3333", role: "receipt" });
    const uob = txn(F.uobTransferToCiti);
    expect(findDuplicate({ ...citi, merchantKey: "citi" }, [{ id: "u", status: "confirmed", occurredAt: uob.occurredAt, amount: uob.amount, currency: uob.currency, role: uob.role, merchantKey: "citibank" }]))
      .toEqual({ action: "merge", with: "u" });
  });
  it("Citi card charge abroad: amount, currency, merchant, time", () => {
    expect(txn(F.citiCharge)).toMatchObject({ kind: "spend", amount: 69000, currency: "IDR", merchantRaw: "SALAD BAR JAKARTA IDN", paymentMethod: "Citi PremierMiles Card ••5555", occurredAt: "2026-11-28T06:26:00.000Z" });
  });
  it("Citi account notices are ignored", () => {
    expect(runParsers(F.citiNotice).type).toBe("ignored");
  });
});

describe("amounts without AI", () => {
  it("OCBC funds transfer is read as a transfer with its amount", () => {
    expect(txn(F.ocbcTransfer)).toMatchObject({ kind: "transfer", amount: 204.88, currency: "SGD", merchantRaw: "Alex's UOB One at UNITED OVERSEAS BANK LTD", paymentMethod: "OCBC FRANK ••1111", occurredAt: "2026-11-28T05:35:00.000Z" });
  });
  it("finds the labelled amount in table, colon and symbol formats", () => {
    expect(labelledAmount(F.ocbcTransfer.text)).toEqual({ amount: 204.88, currency: "SGD" });
    expect(labelledAmount(F.citiPaymentReceived.text)).toEqual({ amount: 760.7, currency: "SGD" });
    expect(labelledAmount(F.citiCharge.text)).toEqual({ amount: 69000, currency: "IDR" });
    expect(labelledAmount("Thanks! Total S$12.30, paid by Visa")).toEqual({ amount: 12.3, currency: "SGD" });
    expect(labelledAmount("Your order has shipped.")).toBeNull();
  });
  it("names the sender sensibly when the AI gives no merchant", () => {
    expect(senderName("Citibank Singapore <alerts@citibank.com.sg>")).toBe("Citibank Singapore");
    expect(senderName("Notifications@ocbc.com")).toBe("ocbc");
  });
});

describe("number formats", () => {
  it("Grab Indonesia: Rp59.400 is 59,400 rupiah, not 59.40", () => {
    expect(txn(F.grabJakarta)).toMatchObject({ amount: 59400, currency: "IDR", merchantRaw: "Grab (ride)", paymentMethod: "card 9742", categoryHint: "Transport" });
  });
  it("reads amounts by the currency's convention", () => {
    expect(parseAmountFor("59.400", "IDR")).toBe(59400);
    expect(parseAmountFor("1.234.567", "IDR")).toBe(1234567);
    expect(parseAmountFor("1,395,000", "IDR")).toBe(1395000);
    expect(parseAmountFor("69000.00", "IDR")).toBe(69000);
    expect(parseAmountFor("1.234,56", "EUR")).toBe(1234.56);
    expect(parseAmountFor("1,234.50", "SGD")).toBe(1234.5);
    expect(parseAmountFor("12.30", "SGD")).toBe(12.3);
    expect(parseAmountFor("8.50", "MYR")).toBe(8.5);
  });
  it("the labelled-amount backstop uses the same rules", () => {
    expect(labelledAmount("| Total Paid | Rp59.400 |")).toEqual({ amount: 59400, currency: "IDR" });
  });
});

describe("holds and reversals", () => {
  it("a UOB 'has been reversed' email is read as a reversal of that charge", () => {
    expect(txn(F.uobReversal)).toMatchObject({ kind: "reversal", amount: 10.6, currency: "SGD", paymentMethod: "UOB card 1234" });
    expect(txn(F.uobHoldReleased)).toMatchObject({ kind: "reversal", amount: 2480000, currency: "IDR", paymentMethod: "UOB card 1111", merchantRaw: "Grab* A-XXXX" });
  });
  it("a round hotel charge at check-in is a deposit hold, not spending", async () => {
    const out = await processEmail(F.citiHotelHold, { ai: null, knowledge: async () => ({ facts: [], examples: [] }), hasHousehold: true, categories: ["Food", "Hotels", "Other"] });
    expect(out.drafts[0]).toMatchObject({ kind: "hold", amount: 20000000, currency: "IDR" });
  });
  it("only round, large hotel/rental charges count as holds", async () => {
    const { looksLikeHold } = await import("../src/lib/pipeline/text");
    expect(looksLikeHold("RAFFLES JAKARTA-HO JAKARTA", 20000000, "IDR")).toBe(true);
    expect(looksLikeHold("RAFFLES JAKARTA-HO JAKARTA", 8734500, "IDR")).toBe(false); // the final bill
    expect(looksLikeHold("Marriott Singapore", 500, "SGD")).toBe(true);
    expect(looksLikeHold("Marriott Singapore", 487.6, "SGD")).toBe(false);
    expect(looksLikeHold("Toast Box", 500, "SGD")).toBe(false);
  });
});

describe("giving", () => {
  it("files donations and red packets under Giving", () => {
    expect(keywordCategory("GIVING.SG DONATION")).toBe("Giving");
    expect(keywordCategory("Community Chest")).toBe("Giving");
    expect(keywordCategory("Willing Hearts")).toBe("Giving");
  });
});

describe("trips", () => {
  it("offers only trips near the spend date and files spends inside a trip by date", async () => {
    const { nearbyTrips, tripByDate } = await import("../src/lib/pipeline/process");
    const trips = [
      { id: "bkk", name: "Agentix Bangkok", start: "2026-10-20", end: "2026-10-23" },
      { id: "ita", name: "Italy", start: "2026-12-18", end: "2026-12-30" },
      { id: "old", name: "CNY 2025", start: "2025-01-28", end: "2025-02-02" },
    ];
    expect(nearbyTrips(trips, "2026-10-21T05:00:00Z").map((t) => t.id)).toEqual(["bkk", "ita"]);
    expect(tripByDate(trips, "2026-10-21T05:00:00Z", "Hotels")).toEqual({ id: "bkk", bucket: "hotels" });
    expect(tripByDate(trips, "2026-10-21T05:00:00Z", "Food")).toEqual({ id: "bkk", bucket: "daily" });
    expect(tripByDate(trips, "2026-11-05T05:00:00Z", "Food")).toBeNull();
  });
});

describe("business trip weekends", () => {
  const trips = [{ id: "t1", name: "Jakarta", start: "2026-11-10", end: "2026-11-20", kind: "business" as const }];
  const ai = (conf: number): Decider => ({
    name: "fake",
    extract: async () => ({ isTransaction: false, confidence: 0 }),
    decide: async () => ({ category: "Food", categoryConfidence: 0.9, allocation: "work", allocationConfidence: conf, pot: null, potConfidence: 0, trip: "t1", tripConfidence: 0.9, bucket: "daily" }),
  });
  const ctx = (d: Decider): ProcessContext => ({ ai: d, knowledge: async () => ({ facts: [], examples: [] }), hasHousehold: true, categories: ["Food", "Other"], trips });

  it("a Sunday meal is your own trip spend, not work", async () => {
    const out = await processEmail(F.uobPaynowBusiness, ctx(ai(0.7)));
    expect(out.drafts[0]).toMatchObject({ allocation: "trip", tripId: "t1" });
  });
  it("keeps work when the AI is sure (learned)", async () => {
    const out = await processEmail(F.uobPaynowBusiness, ctx(ai(0.95)));
    expect(out.drafts[0]).toMatchObject({ allocation: "work", tripId: "t1" });
  });
});

describe("card alert + receipt for one spend", () => {
  const asExisting = (e: Parameters<typeof runParsers>[0], id: string) => {
    const t = txn(e);
    return { id, status: "pending" as const, occurredAt: t.occurredAt, amount: t.amount, currency: t.currency, role: t.role, merchantKey: merchantKey(t.merchantRaw), last4: last4Of(t.paymentMethod) };
  };
  const asNew = (e: Parameters<typeof runParsers>[0]) => {
    const { id: _id, status: _s, ...c } = asExisting(e, "");
    return c;
  };

  it("reads the HSBC alert: card, time, amount, shop", () => {
    expect(txn(F.hsbcNimbus)).toMatchObject({ role: "rail", amount: 24.50, currency: "USD", merchantRaw: "NIMBUS", paymentMethod: "HSBC card ••1234", occurredAt: "2026-12-13T06:44:00.000Z" });
    expect(txn(F.hsbcLink)).toMatchObject({ amount: 26.84, currency: "SGD", merchantRaw: "QUILLAI" });
  });
  it("reads a Stripe-hosted receipt from the merchant's own address", () => {
    expect(txn(F.nimbusReceipt)).toMatchObject({ role: "receipt", amount: 24.50, currency: "USD", merchantRaw: "Nimbus Cloud Inc.", paymentMethod: "Card ••1234" });
  });
  it("reads a Link receipt at what the card was charged", () => {
    expect(txn(F.linkReceipt)).toMatchObject({ role: "receipt", amount: 26.84, currency: "SGD", merchantRaw: "QuillAI, Inc", paymentMethod: "Card ••1234", description: "$20.00" });
  });
  it("Nimbus: the repeated alert and the receipt all fold into one", () => {
    const a1 = asExisting(F.hsbcNimbus, "a1");
    expect(findDuplicate(asNew(F.hsbcNimbusAgain), [a1])).toEqual({ action: "merge", with: "a1" });
    expect(findDuplicate(asNew(F.nimbusReceipt), [a1])).toEqual({ action: "merge", with: "a1" });
  });
  it("QuillAI via Link pairs with the HSBC alert", () => {
    expect(findDuplicate(asNew(F.linkReceipt), [asExisting(F.hsbcLink, "h")])).toEqual({ action: "merge", with: "h" });
  });
  it("FX: receipt in USD, alert in SGD, same shop and card within 3 h", () => {
    const alert = { ...asExisting(F.hsbcLink, "h"), occurredAt: "2026-11-29T12:00:00Z" };
    const receipt = { ...asNew(F.linkReceipt), amount: 20.00, currency: "USD" };
    expect(findDuplicate(receipt, [alert])).toEqual({ action: "merge", with: "h" });
    // Without card digits on one side, 2.5 h apart is only likely.
    expect(findDuplicate({ ...receipt, last4: null }, [alert])).toEqual({ action: "likely", of: "h" });
  });
  it("never pairs two different cards", () => {
    expect(findDuplicate({ ...asNew(F.nimbusReceipt), last4: "9999" }, [asExisting(F.hsbcNimbus, "a1")])).toEqual({ action: "none" });
  });
  it("card digits come only from card labels", () => {
    expect(last4Of("HSBC card ••1234")).toBe("1234");
    expect(last4Of("UOB card 1111")).toBe("1111");
    expect(last4Of("Citi PremierMiles Card ••8630")).toBe("8630");
    expect(last4Of("UOB PayNow a/c 1234")).toBeNull();
    expect(last4Of("OCBC ••4444")).toBeNull();
  });
  it("an HSBC email the reader doesn't know, read by the AI, is the bank leg", async () => {
    const ai: Decider = {
      name: "fake",
      extract: async () => ({ isTransaction: true, confidence: 0.9, amount: 12, currency: "EUR", merchant: "CAFE ROMA", kind: "spend" }),
      decide: async () => ({ category: "Other", categoryConfidence: 0.5, allocation: "personal", allocationConfidence: 0.5, pot: null, potConfidence: 0 }),
    };
    const e = { ...F.hsbcNimbus, text: "Your HSBC card was charged EUR12.00 at CAFE ROMA." };
    const out = await processEmail(e, { ai, knowledge: async () => ({ facts: [], examples: [] }), hasHousehold: false, categories: ["Other"], trips: [] });
    expect(out.drafts[0]).toMatchObject({ role: "rail", amount: 12, currency: "EUR" });
  });
});

describe("emails arriving in any order", () => {
  it("receipt first: the second copy of the alert joins the merged receipt", () => {
    const receipt = { id: "v", status: "pending" as const, occurredAt: "2026-12-13T06:45:45Z", amount: 24.50, currency: "USD", role: "receipt" as const, merchantKey: "nimbus inc", last4: "1234", paired: true };
    const alert = { occurredAt: "2026-12-13T06:44:00Z", amount: 24.50, currency: "USD", role: "rail" as const, merchantKey: "nimbus", last4: "1234" };
    expect(findDuplicate(alert, [receipt])).toEqual({ action: "merge", with: "v" });
    // An hour later it is a new charge.
    expect(findDuplicate({ ...alert, occurredAt: "2026-12-13T08:00:00Z" }, [receipt])).toEqual({ action: "none" });
  });
});

describe("invoice, payment, receipt", () => {
  it("an invoice is a request to pay, not spend", () => {
    expect(runParsers(F.xeroInvoice)).toEqual({ type: "ignored", parser: "xero", reason: "payment request" });
  });
  it("any sender's invoice asking for payment is skipped before the AI", async () => {
    const ai: Decider = { name: "fake", extract: async () => { throw new Error("AI should not be asked"); }, decide: async () => { throw new Error("no"); } };
    const out = await processEmail({ ...F.xeroInvoice, from: "billing@contractor.example" }, { ai, knowledge: async () => ({ facts: [], examples: [] }), hasHousehold: false, categories: ["Other"], trips: [] });
    expect(out).toMatchObject({ status: "ignored", reason: "payment request", drafts: [] });
  });
  it("a receipt for a payment or a paid invoice is not a request", async () => {
    const { isPaymentRequest } = await import("../src/lib/pipeline/text");
    expect(isPaymentRequest(F.xeroReceipt)).toBe(false);
    expect(isPaymentRequest({ subject: "ORDER Invoice 10091927", text: "We have successfully received your payment/deposit. Amount due 0" })).toBe(false);
    expect(isPaymentRequest({ subject: "Your SP bill is ready", text: "Amount due $86.00, due date 20 Dec" })).toBe(false);
  });
  it("Xero's receipt two days after the PayNow is the same payment", () => {
    const rec = txn(F.xeroReceipt);
    expect(rec).toMatchObject({ role: "receipt", amount: 2345.6, currency: "SGD", merchantRaw: "ACME INTERIORS PTE. LTD" });
    const pay = txn(F.uobPaynowAcme);
    const paid = { id: "u", status: "confirmed" as const, occurredAt: pay.occurredAt, amount: pay.amount, currency: pay.currency, role: pay.role, merchantKey: merchantKey(pay.merchantRaw) };
    expect(findDuplicate({ occurredAt: rec.occurredAt, amount: rec.amount, currency: rec.currency, role: rec.role, merchantKey: merchantKey(rec.merchantRaw) }, [paid]))
      .toEqual({ action: "merge", with: "u" });
    // A different amount days later is a different payment, not even a likely one.
    expect(findDuplicate({ occurredAt: rec.occurredAt, amount: 1000, currency: "SGD", role: "receipt", merchantKey: merchantKey(rec.merchantRaw) }, [paid]))
      .toEqual({ action: "none" });
    expect(findDuplicate({ occurredAt: "2026-12-25T01:00:00Z", amount: rec.amount, currency: "SGD", role: "receipt", merchantKey: merchantKey(rec.merchantRaw) }, [paid]))
      .toEqual({ action: "none" });
  });
});

describe("a receipt paid in parts", () => {
  const asRow = (e: Parameters<typeof runParsers>[0], id: string) => {
    const t = txn(e);
    return { id, status: "pending" as const, occurredAt: t.occurredAt, amount: t.amount, currency: t.currency, role: t.role, merchantKey: merchantKey(t.merchantRaw), last4: last4Of(t.paymentMethod) };
  };
  it("Grab's upfront fare + the rest add up to the receipt: both fold into it", () => {
    const a = asRow(F.uobGrabUpfront, "a"), b = asRow(F.uobGrabRest, "b"), r = asRow(F.grabRideSplit, "r");
    expect([a.amount, b.amount, r.amount]).toEqual([25.4, 5.6, 31]);
    // Neither charge alone matches the receipt.
    expect(findDuplicate(r, [a, b])).toEqual({ action: "none" });
    expect(findSplit(r, [a, b])).toEqual(["a", "b"]);
  });
  it("only exact sums, same shop, same card, within 3 h", () => {
    const a = asRow(F.uobGrabUpfront, "a"), b = asRow(F.uobGrabRest, "b"), r = asRow(F.grabRideSplit, "r");
    expect(findSplit({ ...r, amount: 31.1 }, [a, b])).toBeNull();
    expect(findSplit(r, [a, { ...b, merchantKey: "koufu kca2" }])).toBeNull();
    expect(findSplit(r, [a, { ...b, last4: "9999" }])).toBeNull();
    expect(findSplit(r, [a, { ...b, occurredAt: "2026-12-16T14:00:00Z" }])).toBeNull();
    expect(findSplit(r, [a, { ...b, paired: true }])).toBeNull();
  });
});

describe("possible duplicate needs more than a shared word", () => {
  // Two shops in one city, 1.5 h apart, different amounts (seen in Milan, Dec).
  const card = { id: "m", occurredAt: "2026-12-17T09:48:09Z", amount: 40, currency: "EUR", role: "rail" as const, merchantKey: merchantKey("Mcs Milano"), status: "pending" as const };
  const other = { occurredAt: "2026-12-17T11:15:04Z", amount: 92.9, currency: "EUR", role: "receipt" as const, merchantKey: merchantKey("OVS Milano") };
  it("a city name is not a shop name", () => {
    expect(findDuplicate(other, [card])).toEqual({ action: "none" });
    expect(findDuplicate({ ...other, occurredAt: "2026-12-17T10:00:00Z" }, [card])).toEqual({ action: "none" });
  });
  const shoes = { ...card, merchantKey: merchantKey("Calzature Uno Milano") };
  const shoes2 = { ...other, merchantKey: merchantKey("CALZATURE UNO SRL") };
  it("same shop, same currency, very different amounts: separate spends", () => {
    expect(findDuplicate(shoes2, [shoes])).toEqual({ action: "none" });
  });
  it("same shop with close amounts or another currency is still flagged", () => {
    expect(findDuplicate({ ...shoes2, amount: 41 }, [shoes])).toEqual({ action: "likely", of: "m" });
    expect(findDuplicate({ ...shoes2, amount: 61.2, currency: "SGD" }, [shoes])).toEqual({ action: "likely", of: "m" });
  });
});

describe("Grooming, Fashion and payment processors", () => {
  it("keyword categories", () => {
    expect(keywordCategory("HAIR BAR SG")).toBe("Grooming");
    expect(keywordCategory("The Barber Club")).toBe("Grooming");
    expect(keywordCategory("UNIQLO ION")).toBe("Fashion");
    expect(keywordCategory("OVS Milano")).toBe("Fashion");
    expect(keywordCategory("SHOPEE SINGAPORE")).toBe("Shopping");
  });
  it("a processor's name is not a shop: never matched to past decisions", () => {
    expect(isPaymentProcessor("FOMO PAY PTE. LTD.")).toBe(true);
    expect(isPaymentProcessor("STRIPE PAYMENTS SING")).toBe(true);
    expect(isPaymentProcessor("FOMO PAY-HAIR BAR")).toBe(false);
  });
});
