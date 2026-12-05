import { describe, expect, it } from "vitest";
import { runParsers } from "../src/lib/pipeline/parsers";
import { capturedAlready } from "../src/lib/pipeline/dedupe";
import { merchantKey } from "../src/lib/pipeline/categorize";

const summary = {
  messageId: "m", from: "Link <notifications@link.com>", subject: "Your November transaction summary is ready",
  date: "2026-12-03T23:24:23Z", labels: [],
  text: `Your November activity
Here's what you spent last month

https://app.link.com/api/merchants/acct_1/logo?theme=light

Grok xAI Nov 11

Rp294,500.00

https://app.link.com/api/merchants/acct_2/logo?theme=light

Anthropic Renewed Nov 25

S$30.00

https://app.link.com/api/merchants/acct_3/logo?theme=light

OpenRouter Nov 29

$11.77

View details : https://app.link.com/activity`,
};

describe("Link activity summary", () => {
  it("reads each listed spend with its own date and currency", () => {
    const r = runParsers(summary);
    expect(r.type).toBe("transaction");
    if (r.type !== "transaction") return;
    expect(r.txns.map((t) => [t.merchantRaw, t.amount, t.currency, t.occurredAt.slice(0, 10), t.summary])).toEqual([
      ["Grok xAI", 294500, "IDR", "2026-11-11", true],
      ["Anthropic", 30, "SGD", "2026-11-25", true],
      ["OpenRouter", 11.77, "USD", "2026-11-29", true],
    ]);
  });

  it("skips a line already captured nearby, by amount or by name", () => {
    const line = { occurredAt: "2026-11-25T04:00:00Z", amount: 30, currency: "SGD", merchantKey: merchantKey("Anthropic") };
    expect(capturedAlready(line, [{ occurredAt: "2026-11-25T10:00:00Z", amount: 30, currency: "SGD", merchantKey: "stripe" }])).toBe(true);
    expect(capturedAlready(line, [{ occurredAt: "2026-11-24T10:00:00Z", amount: 41.2, currency: "USD", merchantKey: merchantKey("ANTHROPIC, PBC") }])).toBe(true);
    expect(capturedAlready(line, [{ occurredAt: "2026-11-10T10:00:00Z", amount: 30, currency: "SGD", merchantKey: "anthropic" }])).toBe(false);
    expect(capturedAlready(line, [{ occurredAt: "2026-11-25T10:00:00Z", amount: 12, currency: "SGD", merchantKey: "grab" }])).toBe(false);
  });
});
