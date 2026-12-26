import { isWiseTopUp, TOP_UP_NOTE } from "./wise";

/**
 * Standing rule: money moved from a bank into your own account elsewhere (Wise, Coinhako)
 * is a transfer, never spending. What you spend or buy from that account is what counts.
 * See CLAUDE.md "Product rule: top-ups are never spending".
 */
export interface TopUpLeg { kind: string; role: string; merchantKey: string; merchantRaw: string; paymentMethod?: string | null }

/** Coinhako's PayNow names: "SBI COINHAKO TECH PL", "HAKO TECHNOLOGY PL". */
const COINHAKO = /\b(coinhako|hako technology|hako tech)\b/;
export const COINHAKO_NOTE = "Coinhako top-up";

/** The note for a bank leg that only tops up one of your own accounts, or null. */
export function topUpNote(t: TopUpLeg): string | null {
  if (t.role !== "rail") return null;
  if (t.kind === "spend" && isWiseTopUp({ merchantKey: t.merchantKey, merchantRaw: t.merchantRaw, paymentMethod: t.paymentMethod ?? null })) return TOP_UP_NOTE;
  // Coinhako's own buy receipts are the investment; the deposit that funded them is not.
  if ((t.kind === "spend" || t.kind === "investment") && COINHAKO.test(t.merchantKey) && !/coinhako wallet/i.test(t.paymentMethod ?? "")) return COINHAKO_NOTE;
  return null;
}

/** A row already filed as a top-up transfer (pairs only through its own rules, never by amount). */
export const isTopUpTransfer = (t: TopUpLeg) => t.kind === "transfer" && topUpNote({ ...t, kind: "spend" }) !== null;
