import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { looksLikeHold, ZERO_DECIMAL } from "../pipeline/text";

const DAY = 86400e3;

/**
 * A released hold ("… has been reversed"): cancel the charge it released — same card,
 * amount and currency, up to 30 days earlier. Returns the cancelled spend's id, if any.
 * Every query is scoped to `userId`.
 */
export async function applyReversal(db: SupabaseClient, userId: string, r: {
  amount: number; currency: string; paymentMethod?: string | null; occurredAt: string; merchantRaw?: string;
}): Promise<string | null> {
  const at = new Date(r.occurredAt).getTime();
  // UOB writes rupiah/yen reversals in cents: "5720000.00 IDR" releases a 57,200 charge.
  const amounts = ZERO_DECIMAL.has(r.currency) && r.amount % 100 === 0 ? [r.amount, r.amount / 100] : [r.amount];
  let q = db.from("transactions").select("id, occurred_at, description, merchant_raw")
    .eq("user_id", userId).in("amount", amounts).eq("currency", r.currency)
    .in("kind", ["spend", "hold"]).neq("status", "rejected").is("duplicate_of", null)
    .gte("occurred_at", new Date(at - 30 * DAY).toISOString()).lte("occurred_at", new Date(at + 3600e3).toISOString());
  if (r.paymentMethod) q = q.eq("payment_method", r.paymentMethod);
  const { data } = await q.order("occurred_at", { ascending: false }).limit(10);
  // Same merchant descriptor first (e.g. the Grab booking code), else the latest.
  const hit = data?.find((x) => r.merchantRaw && x.merchant_raw === r.merchantRaw) ?? data?.[0];
  if (!hit) return null;
  await db.from("transactions").update({
    status: "rejected", reviewed_at: new Date().toISOString(),
    description: [hit.description, "Reversed by the bank"].filter(Boolean).join(" · ").slice(0, 500),
  }).eq("id", hit.id).eq("user_id", userId);
  return hit.id as string;
}

const words = (k: string | null) => (k ?? "").split(" ").filter((w) => w.length > 2).slice(0, 2).join(" ");

/**
 * Deposit holds are settled by the final bill: a later charge from the same merchant on
 * the same card within 30 days. The hold is then dropped (it was never spending).
 * Also marks waiting round hotel/rental charges as holds (e.g. read before this rule).
 */
export async function resolveHolds(db: SupabaseClient, userId: string): Promise<number> {
  let changed = 0;
  const since = new Date(Date.now() - 60 * DAY).toISOString();

  // Waiting charges that look like holds become holds.
  const pend = await db.from("transactions").select("id, merchant_raw, merchant, amount, currency, categories(name)")
    .eq("user_id", userId).eq("status", "pending").eq("kind", "spend").is("duplicate_of", null).gte("occurred_at", since).limit(100);
  for (const r of pend.data ?? []) {
    const cat = (r.categories as unknown as { name: string } | null)?.name ?? null;
    if (looksLikeHold(r.merchant_raw ?? r.merchant ?? "", Number(r.amount), r.currency, cat)) {
      await db.from("transactions").update({ kind: "hold" }).eq("id", r.id).eq("user_id", userId);
      changed++;
    }
  }

  // Holds with a final bill: drop the hold.
  const holds = await db.from("transactions").select("id, occurred_at, merchant_key, payment_method")
    .eq("user_id", userId).eq("kind", "hold").neq("status", "rejected").is("duplicate_of", null).gte("occurred_at", since);
  for (const h of holds.data ?? []) {
    const at = new Date(h.occurred_at).getTime();
    let q = db.from("transactions").select("id, merchant_key")
      .eq("user_id", userId).eq("kind", "spend").neq("status", "rejected").is("duplicate_of", null)
      .gt("occurred_at", h.occurred_at).lte("occurred_at", new Date(at + 30 * DAY).toISOString());
    if (h.payment_method) q = q.eq("payment_method", h.payment_method);
    const { data } = await q.order("occurred_at").limit(20);
    const bill = (data ?? []).find((s) => words(s.merchant_key) && words(s.merchant_key) === words(h.merchant_key));
    if (!bill) continue;
    await db.from("transactions").update({ status: "rejected", duplicate_of: bill.id, reviewed_at: new Date().toISOString() })
      .eq("id", h.id).eq("user_id", userId);
    changed++;
  }
  return changed;
}
