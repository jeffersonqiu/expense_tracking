import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { awaitingTopUp, isWiseTopUp, isWiseTransfer, pickTopUp, pickTransfer, type Leg } from "../pipeline/wise";

const COLS = "id, occurred_at, amount, currency, fx_rate, base_currency, base_amount, merchant_key, merchant_raw, merchant, payment_method, description, status, duplicate_of";
type Row = { id: string; occurred_at: string; amount: number | string; currency: string; fx_rate: number | string | null; base_currency: string; base_amount: number | string | null; merchant_key: string | null; merchant_raw: string | null; merchant: string | null; payment_method: string | null; description: string | null; status: Leg["status"]; duplicate_of: string | null };
const leg = (r: Row): Leg => ({
  id: r.id, occurredAt: r.occurred_at, amount: Number(r.amount), currency: r.currency, merchantKey: r.merchant_key ?? "",
  merchantRaw: r.merchant_raw ?? r.merchant ?? "", paymentMethod: r.payment_method, status: r.status, duplicateOf: r.duplicate_of,
});

/**
 * Fold the bank top-up and the Wise transfer email into one spend: who received
 * it and what arrived (from Wise), what left your bank (from the bank alert).
 * Your decisions win: if you already accepted one side, the other joins it.
 * Every query is scoped to `userId`.
 */
export async function mergeWiseLegs(db: SupabaseClient, userId: string, id: string): Promise<boolean> {
  const self = (await db.from("transactions").select(COLS).eq("id", id).eq("user_id", userId).maybeSingle()).data as Row | null;
  if (!self || self.duplicate_of || self.status === "rejected") return false;
  const me = leg(self);
  if (!isWiseTransfer(me) && !isWiseTopUp(me)) return false;
  const at = new Date(self.occurred_at).getTime();
  const { data } = await db.from("transactions").select(COLS).eq("user_id", userId).is("duplicate_of", null).neq("status", "rejected")
    .gte("occurred_at", new Date(at - 3600e3).toISOString()).lte("occurred_at", new Date(at + 3600e3).toISOString());
  const rows = (data ?? []) as Row[];
  const legs = rows.map(leg);

  let transfer: Row | undefined;
  let topUp: Row | undefined;
  if (isWiseTransfer(me)) {
    if (!awaitingTopUp(me)) return false;
    const t = pickTopUp(me, legs);
    transfer = self;
    topUp = t ? rows.find((r) => r.id === t.id) : undefined;
  } else {
    const tr = pickTransfer(me, legs);
    topUp = self;
    transfer = tr ? rows.find((r) => r.id === tr.id) : undefined;
  }
  if (!transfer || !topUp) return false;
  if (transfer.status === "confirmed" && topUp.status === "confirmed") return false; // both already reviewed by you

  const paid = {
    amount: topUp.amount, currency: topUp.currency, fx_rate: topUp.fx_rate, base_currency: topUp.base_currency,
    base_amount: topUp.base_amount, needs_manual_amount: false,
  };
  const via = `${topUp.payment_method ?? "Bank"} → Wise`;
  if (topUp.status === "confirmed") {
    // You accepted the bank alert: it stays, and learns who received the money.
    await db.from("transactions").update({
      merchant_raw: transfer.merchant_raw, merchant: transfer.merchant, merchant_key: transfer.merchant_key,
      description: transfer.description, payment_method: via,
    }).eq("id", topUp.id).eq("user_id", userId);
    await db.from("transactions").update({ status: "rejected", duplicate_of: topUp.id }).eq("id", transfer.id).eq("user_id", userId);
  } else {
    await db.from("transactions").update({ ...paid, payment_method: via }).eq("id", transfer.id).eq("user_id", userId);
    await db.from("transactions").update({ status: "rejected", duplicate_of: transfer.id }).eq("id", topUp.id).eq("user_id", userId);
  }
  return true;
}

/**
 * A bank payment into Wise that only topped up your Wise balance ("You added 1,000,000 IDR
 * to your account") is moving money: it becomes a transfer, and the Wise card spends
 * made from that balance are the spending. Pairs each top-up email with the nearest
 * unpaired bank payment to Wise within 45 minutes, either order of arrival.
 */
export async function settleWiseTopUps(db: SupabaseClient, userId: string): Promise<number> {
  const { data: emails } = await db.from("source_emails").select("id, received_at")
    // By subject too: emails read before the Wise reader knew top-ups have no reason set.
    .eq("user_id", userId).ilike("from_address", "%wise.com%").ilike("subject", "money added%")
    .or("reason.is.null,reason.neq.balance top-up · paired")
    .gte("received_at", new Date(Date.now() - 30 * 86400e3).toISOString()).limit(20);
  let n = 0;
  for (const e of emails ?? []) {
    const at = new Date(e.received_at).getTime();
    const { data } = await db.from("transactions").select(COLS).eq("user_id", userId).eq("kind", "spend")
      .is("duplicate_of", null).neq("status", "rejected")
      .gte("occurred_at", new Date(at - 45 * 60e3).toISOString()).lte("occurred_at", new Date(at + 45 * 60e3).toISOString());
    const leg0 = ((data ?? []) as Row[]).filter((r) => isWiseTopUp(leg(r)))
      .sort((a, b) => Math.abs(new Date(a.occurred_at).getTime() - at) - Math.abs(new Date(b.occurred_at).getTime() - at))[0];
    if (!leg0) continue;
    await db.from("transactions").update({
      kind: "transfer", status: "confirmed", reviewed_at: new Date().toISOString(), needs_manual_amount: false,
      // Moving money to your own Wise balance belongs to no budget, trip or claim.
      allocation: "personal", category_id: null, trip_id: null, trip_bucket: null, claim_status: null,
      household_id: null, household_pot: null, giving_kind: null, adhoc_bucket_id: null, project_id: null,
      description: [leg0.description, "Wise balance top-up"].filter(Boolean).join(" · ").slice(0, 500),
    }).eq("id", leg0.id).eq("user_id", userId);
    await db.from("source_emails").update({ reason: "balance top-up · paired" }).eq("id", e.id).eq("user_id", userId);
    n++;
  }
  return n;
}
