import { describe, expect, it } from "vitest";
import { processEmail, type ProcessContext } from "../src/lib/pipeline/process";
import { amountAppearsIn, isBankSender } from "../src/lib/pipeline/text";
import type { Decider } from "../src/lib/ai/types";
import type { IncomingEmail } from "../src/lib/pipeline/types";

// Made-up myBCA alerts (the real format is finalised from the first emails that arrive).
const qris = (amount: string): IncomingEmail => ({
  messageId: "bca1", threadId: "bca1", from: "myBCA <bca@bca.co.id>", subject: "QRIS Payment Successful",
  date: "2027-01-01T12:05:42Z", labels: ["INBOX"],
  text: `Transaction Successful\nQRIS Payment\nMerchant Name : TOKO CONTOH, Kota\nMerchant Location : BANDUNG\nAcquirer : GOPAY\nSource of Fund : TAHAPAN XPRESI 0000****00\nTotal Payment : ${amount}\nTransaction Date : 01 Jan 2027 19:05:42`,
});

const ctx = (ai: Decider | null): ProcessContext => ({
  ai, knowledge: async () => ({ facts: [], examples: [] }), hasHousehold: false, categories: ["Food", "Other"],
  trips: [{ id: "id", name: "Trip", start: "2026-12-30", end: "2027-01-03", kind: "personal" }],
});
const ai = (amount: number): Decider => ({
  name: "fake",
  extract: async () => ({ isTransaction: true, confidence: 0.9, amount, currency: "IDR", merchant: "TOKO CONTOH, Kota", kind: "spend" }),
  decide: async () => ({ category: "Food", categoryConfidence: 0.8, allocation: "personal", allocationConfidence: 0.8, pot: null, potConfidence: 0, trip: "id", tripConfidence: 0.9, bucket: "daily" }),
});

describe("BCA alerts", () => {
  it("BCA is a bank: its alert is the payment leg", () => {
    expect(isBankSender("myBCA <bca@bca.co.id>")).toBe(true);
    expect(isBankSender("klikbca@klikbca.com")).toBe(true);
  });

  it("finds IDR amounts written either way", () => {
    expect(amountAppearsIn("Total Payment : IDR 123,400.00", 123400)).toBe(true);
    expect(amountAppearsIn("Total Payment : Rp 123.400", 123400)).toBe(true);
    expect(amountAppearsIn("Rp 1.234.567", 1234567)).toBe(true);
    expect(amountAppearsIn("Rp 123.400", 12340)).toBe(false);
    expect(amountAppearsIn("Total 1.234", 123400)).toBe(false);
  });

  for (const written of ["IDR 123,400.00", "Rp 123.400"]) {
    it(`a QRIS payment (${written}) becomes an IDR spend in the trip`, async () => {
      const out = await processEmail(qris(written), ctx(ai(123400)));
      expect(out.status).toBe("transaction");
      expect(out.drafts[0]).toMatchObject({ amount: 123400, currency: "IDR", kind: "spend", role: "rail", tripId: "id" });
    });
  }

  it("with AI off it waits in Review, not dropped", async () => {
    const out = await processEmail(qris("IDR 123,400.00"), ctx(null));
    expect(out.status).toBe("needs_review");
  });

  it("a verification code is not a transaction", async () => {
    const out = await processEmail({ ...qris(""), from: "klikbca@klikbca.com", subject: "Internet Banking Verification Code",
      text: "Silakan masukkan kode di bawah ini untuk memverifikasi E-mail Internet Banking BCA Anda: Kode Verifikasi : 123456" }, ctx(ai(1)));
    expect(out.status).toBe("rejected");
  });
});

describe("BCA alerts in Indonesian", () => {
  it("'Pembayaran QRIS' reaches the AI reader", async () => {
    const e = { ...qris("Rp 123.400"), subject: "Pembayaran QRIS Berhasil",
      text: "Transaksi Berhasil\nPembayaran QRIS\nNama Merchant : TOKO CONTOH\nTotal Pembayaran : Rp 123.400" };
    const out = await processEmail(e, ctx(ai(123400)));
    expect(out.drafts[0]).toMatchObject({ amount: 123400, currency: "IDR" });
  });
});
