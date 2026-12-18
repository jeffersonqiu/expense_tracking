/**
 * Cross-source duplicate detection.
 * A merchant receipt (TADA/Grab/Shopee/Stripe/Nimbus) and a payment-rail alert
 * (UOB/OCBC PayNow, HSBC/Citi card alert) describe one spend. They become one row
 * with the receipt's merchant and the bank's amount; the other row is kept as rejected
 * with duplicate_of set, never deleted.
 */

export interface DedupeCandidate {
  id?: string;
  occurredAt: string;
  amount: number;
  currency: string;
  role: "receipt" | "rail";
  merchantKey: string;
  /** Last 4 digits of the card, when the email shows them. */
  last4?: string | null;
}

export interface ExistingTxn extends DedupeCandidate {
  id: string;
  status: "pending" | "confirmed" | "rejected";
  /** Already has its receipt/alert counterpart; can't absorb another. */
  paired?: boolean;
}

/**
 * merge: one spend; the receipt's merchant and the bank's amount and date are kept (merge_duplicate in SQL).
 * likely: probably one spend; both stay and Review offers a one-tap merge.
 */
export type DedupeDecision =
  | { action: "none" }
  | { action: "merge"; with: string }
  | { action: "likely"; of: string };

const RECEIPT_RAIL_WINDOW_MS = 3 * 3600e3;
const SAME_ROLE_WINDOW_MS = 10 * 60e3;
const SAME_MERCHANT_WINDOW_MS = 60 * 60e3;
/** A bank can post a charge a day or two after the receipt. */
export const LIKELY_WINDOW_MS = 48 * 3600e3;
/** A shop's "receipt for your payment" can come days after a bank transfer. */
const CONFIRMATION_WINDOW_MS = 7 * 86400e3;
/** How far around a new spend to look for its other email. */
export const LOOKUP_WINDOW_MS = CONFIRMATION_WINDOW_MS;

// Words too common to tie a receipt to a card alert on their own: generic business words,
// and places (two shops in one city share "milano"; keep in sync with migration 0036).
export const GENERIC = new Set([
  "singapore", "store", "online", "payment", "order", "shop", "services", "service", "company", "trading", "group",
  "international", "global", "paynow", "transfer", "limited", "private", "enterprise", "enterprises", "holdings",
  "restaurant", "ristorante", "trattoria", "pizzeria", "coffee", "bakery", "pharmacy", "pharmacie", "farmacia",
  "supermarket", "supermercato", "market", "outlet", "branch", "express", "centre", "center", "central", "plaza", "airport", "station",
  "milano", "milan", "firenze", "florence", "venezia", "venice", "napoli", "naples", "torino", "turin", "bologna", "verona", "italia", "italy",
  "paris", "france", "london", "europe", "tokyo", "osaka", "kyoto", "japan", "seoul", "korea", "bangkok", "thailand", "phuket",
  "jakarta", "indonesia", "surabaya", "bandung", "malaysia", "kuala", "lumpur", "penang", "johor", "dubai", "sydney", "melbourne",
  "australia", "hongkong", "china", "shanghai", "beijing", "taipei", "taiwan", "vietnam", "hanoi", "manila",
]);
/** Same currency: amounts this close can be one spend (rounding, a fee). Different currencies can't be compared. */
const LIKELY_AMOUNT_TOLERANCE = 0.05;

/** Distinctive words of a merchant key ("sp spotminders" -> ["spotminders"]). */
function words(key: string): string[] {
  return key.split(" ").filter((w) => w.length >= 5 && !GENERIC.has(w) && !/^\d+$/.test(w));
}

/** Same shop by name: the bank's descriptor and the shop's name share a distinctive word. */
export function sameMerchant(a: string, b: string): boolean {
  const wb = new Set(words(b));
  return words(a).some((w) => wb.has(w));
}

/** Card digits in a payment-method label: "HSBC card ••1234", "UOB card 1234", "Card ••1234". */
export function last4Of(paymentMethod: string | null | undefined): string | null {
  return /\bcard\s*(?:••|ending\s+)?(\d{4})\b/i.exec(paymentMethod ?? "")?.[1] ?? null;
}

/**
 * Rule (receipt = merchant email, rail = bank/card alert), never across two different cards:
 * - confident: receipt + rail, same amount and currency, within 3 h;
 *   receipt + rail, same shop name, within 1 h (any amount: FX or a misread total; the bank's amount wins),
 *   or within 3 h when both show the same card, or within 7 days with the same amount
 *   (a shop's receipt for a bank transfer, sent days later);
 *   the same shop and amount within 10 min of an email of the same kind (sent twice).
 * - likely: receipt + rail, same shop name, within 48 h, and amounts that could be one spend:
 *   different currencies (FX), or the same currency within 5%. A name alone is not enough.
 */
export function findDuplicate(c: DedupeCandidate, existing: ExistingTxn[]): DedupeDecision {
  const t = new Date(c.occurredAt).getTime();
  const gap = (x: ExistingTxn) => Math.abs(new Date(x.occurredAt).getTime() - t);
  const sameMoney = (x: ExistingTxn) => x.currency === c.currency && Math.abs(x.amount - c.amount) < 0.005;
  const cardsDiffer = (x: ExistingTxn) => !!c.last4 && !!x.last4 && c.last4 !== x.last4;
  const sameCard = (x: ExistingTxn) => !!c.last4 && c.last4 === x.last4;

  // Closest first.
  const live = existing.filter((x) => x.status !== "rejected" && !cardsDiffer(x)).sort((a, b) => gap(a) - gap(b));
  const other = live.filter((x) => x.role !== c.role && !x.paired);

  // The same email twice (e.g. a bank sending one alert twice) is caught within 10 min, also
  // when the first copy has already been folded into its receipt.
  const resent = (x: ExistingTxn) => sameMoney(x) && gap(x) <= SAME_ROLE_WINDOW_MS
    && (x.role === c.role ? x.merchantKey === c.merchantKey : !!x.paired && sameMerchant(x.merchantKey, c.merchantKey));
  const exact = other.find((x) => sameMoney(x) && gap(x) <= RECEIPT_RAIL_WINDOW_MS) ?? live.find(resent);
  if (exact) return { action: "merge", with: exact.id };

  const named = other.filter((x) => sameMerchant(x.merchantKey, c.merchantKey));
  const byName = named.find((x) => gap(x) <= SAME_MERCHANT_WINDOW_MS || (sameCard(x) && gap(x) <= RECEIPT_RAIL_WINDOW_MS)
    || (sameMoney(x) && gap(x) <= CONFIRMATION_WINDOW_MS));
  if (byName) return { action: "merge", with: byName.id };

  const closeMoney = (x: ExistingTxn) => x.currency !== c.currency
    || Math.abs(x.amount - c.amount) <= LIKELY_AMOUNT_TOLERANCE * Math.max(x.amount, c.amount);
  const likely = named.find((x) => gap(x) <= LIKELY_WINDOW_MS && closeMoney(x));
  if (likely) return { action: "likely", of: likely.id };
  return { action: "none" };
}

/**
 * One receipt paid in parts: Grab charges the upfront fare, then the rest when the ride
 * ends (S$25.40 + S$5.60 for a S$31.00 receipt). The receipt's total is the spend when
 * 2-4 card charges from the same shop, within 3 h, add up to it exactly.
 * Returns the charges to fold into the receipt, or null.
 */
export function findSplit(receipt: ExistingTxn | DedupeCandidate, charges: ExistingTxn[]): string[] | null {
  if (receipt.role !== "receipt") return null;
  const t = new Date(receipt.occurredAt).getTime();
  const mine = new Set(looseWords(receipt.merchantKey));
  const parts = charges.filter((x) => x.role === "rail" && x.status !== "rejected" && !x.paired && x.currency === receipt.currency
    && x.amount < receipt.amount && Math.abs(new Date(x.occurredAt).getTime() - t) <= RECEIPT_RAIL_WINDOW_MS
    && !(receipt.last4 && x.last4 && receipt.last4 !== x.last4)
    && looseWords(x.merchantKey).some((w) => mine.has(w)));
  const cents = (n: number) => Math.round(n * 100);
  const want = cents(receipt.amount);
  const n = parts.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const ij = cents(parts[i]!.amount) + cents(parts[j]!.amount);
    if (ij === want) return [parts[i]!.id, parts[j]!.id];
    for (let k = j + 1; k < n; k++) {
      const ijk = ij + cents(parts[k]!.amount);
      if (ijk === want) return [parts[i]!.id, parts[j]!.id, parts[k]!.id];
      for (let l = k + 1; l < n; l++) if (ijk + cents(parts[l]!.amount) === want) return [parts[i]!.id, parts[j]!.id, parts[k]!.id, parts[l]!.id];
    }
  }
  return null;
}

/** Name words for matching parts of one charge ("grab ride" ~ "grab"). */
function looseWords(key: string): string[] {
  return key.split(" ").filter((w) => w.length >= 4 && !FILLER.has(w) && !GENERIC.has(w) && !/^\d+$/.test(w));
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
