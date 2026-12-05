/**
 * Cross-source duplicate detection.
 * A merchant receipt (TADA/Grab/Shopee/Stripe) and a payment-rail alert
 * (UOB/OCBC PayNow, card alert) for the same amount close in time describe one
 * spend. The receipt is kept as the primary row; the rail is marked duplicate.
 */

export interface DedupeCandidate {
  id?: string;
  occurredAt: string;
  amount: number;
  currency: string;
  role: "receipt" | "rail";
  merchantKey: string;
}

export interface ExistingTxn extends DedupeCandidate {
  id: string;
  /** Only pending rows may be demoted to duplicates. */
  status: "pending" | "confirmed" | "rejected";
  /** Already has its receipt/alert counterpart; can't absorb another by name. */
  paired?: boolean;
}

export type DedupeDecision =
  | { action: "none" }
  | { action: "candidate_is_duplicate"; of: string }
  | { action: "existing_is_duplicate"; id: string };

const RECEIPT_RAIL_WINDOW_MS = 3 * 3600e3;
const SAME_ROLE_WINDOW_MS = 10 * 60e3;
const SAME_MERCHANT_WINDOW_MS = 60 * 60e3;

// Words too common to tie a receipt to a card alert on their own.
const GENERIC = new Set(["singapore", "store", "online", "payment", "order", "shop", "services", "service", "company", "trading", "group", "international", "global", "paynow", "transfer", "limited"]);

/** Distinctive words of a merchant key ("sp spotminders" -> ["spotminders"]). */
function words(key: string): string[] {
  return key.split(" ").filter((w) => w.length >= 5 && !GENERIC.has(w) && !/^\d+$/.test(w));
}

/** Same shop by name: the bank's descriptor and the shop's name share a distinctive word. */
export function sameMerchant(a: string, b: string): boolean {
  const wb = new Set(words(b));
  return words(a).some((w) => wb.has(w));
}

export function findDuplicate(c: DedupeCandidate, existing: ExistingTxn[]): DedupeDecision {
  const t = new Date(c.occurredAt).getTime();
  const sameMoney = (x: ExistingTxn) =>
    x.currency === c.currency && Math.abs(x.amount - c.amount) < 0.005 && x.status !== "rejected";
  const near = (x: ExistingTxn, window: number) => Math.abs(new Date(x.occurredAt).getTime() - t) <= window;

  // Closest match first.
  const matches = existing
    .filter(sameMoney)
    .sort((a, b) => Math.abs(new Date(a.occurredAt).getTime() - t) - Math.abs(new Date(b.occurredAt).getTime() - t));

  for (const x of matches) {
    if (x.role !== c.role && near(x, RECEIPT_RAIL_WINDOW_MS)) {
      if (c.role === "rail") return { action: "candidate_is_duplicate", of: x.id };
      if (x.status === "pending") return { action: "existing_is_duplicate", id: x.id };
      // Rail already confirmed by the user: keep theirs, drop the receipt.
      return { action: "candidate_is_duplicate", of: x.id };
    }
    if (x.role === c.role && x.merchantKey === c.merchantKey && near(x, SAME_ROLE_WINDOW_MS)) {
      return { action: "candidate_is_duplicate", of: x.id };
    }
  }

  // A receipt can misread the total (a line item, a guessed currency) while the bank
  // alert has what was charged. Same shop within the hour, no exact pair: one spend,
  // and the bank's amount is kept.
  const byName = existing
    .filter((x) => x.role !== c.role && x.status !== "rejected" && !x.paired && near(x, SAME_MERCHANT_WINDOW_MS) && sameMerchant(x.merchantKey, c.merchantKey))
    .sort((a, b) => Math.abs(new Date(a.occurredAt).getTime() - t) - Math.abs(new Date(b.occurredAt).getTime() - t))[0];
  if (byName) {
    if (c.role === "receipt") return { action: "candidate_is_duplicate", of: byName.id };
    if (byName.status === "pending") return { action: "existing_is_duplicate", id: byName.id };
    return { action: "candidate_is_duplicate", of: byName.id };
  }
  return { action: "none" };
}

const SUMMARY_WINDOW_MS = 4 * 86400e3;
const FILLER = new Set(["inc", "llc", "ltd", "pte", "the", "com", "www", "co"]);

/**
 * A line in an activity summary (e.g. Link's monthly email) repeats a spend that was
 * usually captured from its own receipt or card alert. It counts as captured when a
 * row within a few days has the same amount, or the same merchant name.
 */
export function capturedAlready(
  line: { occurredAt: string; amount: number; currency: string; merchantKey: string },
  rows: { occurredAt: string; amount: number; currency: string; merchantKey: string }[],
): boolean {
  const t = new Date(line.occurredAt).getTime();
  const loose = (k: string) => k.split(" ").filter((w) => w.length >= 3 && !FILLER.has(w) && !GENERIC.has(w));
  const mine = new Set(loose(line.merchantKey));
  return rows.some((r) => {
    if (Math.abs(new Date(r.occurredAt).getTime() - t) > SUMMARY_WINDOW_MS) return false;
    if (r.currency === line.currency && Math.abs(r.amount - line.amount) < 0.005) return true;
    return loose(r.merchantKey).some((w) => mine.has(w));
  });
}
