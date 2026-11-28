import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isHouseholdUtility, keywordCategory, merchantKey } from "../pipeline/categorize";
import { nearbyTrips, sgtWhen } from "../pipeline/process";
import { compactBody } from "../pipeline/text";
import { makeDecider } from "./ingest";
import { knowledgeFor } from "./knowledge";

/**
 * Spends waiting in Review from before the quick picks existed have no category
 * ranking. Ask the AI once per spend and store the ranking (and a category if
 * none was suggested); allocation and other choices are left as they are.
 * Every query is scoped to `userId`.
 */
export async function backfillRanks(db: SupabaseClient, userId: string, max = 8): Promise<number> {
  const { data } = await db.from("transactions")
    .select("id, merchant, merchant_raw, merchant_key, amount, currency, occurred_at, counterparty_type, payment_method, kind, allocation, category_id, suggestion, source_emails(body_text)")
    .eq("user_id", userId).eq("status", "pending").is("duplicate_of", null)
    .not("kind", "in", "(transfer,card_payment,investment)").not("allocation", "in", "(giving,investment)")
    .order("occurred_at").limit(40);
  const rows = (data ?? []).filter((r) => !(r.suggestion as { ranks?: string[] } | null)?.ranks).slice(0, max);
  if (!rows.length) return 0;
  const ai = await makeDecider(db, userId).catch(() => null);
  if (!ai) return 0;
  const [cats, hh, trips] = await Promise.all([
    db.from("categories").select("id, name").eq("user_id", userId),
    db.from("households").select("id").or(`owner_id.eq.${userId}`).limit(1),
    db.from("trips").select("id, name, kind, start_date, end_date").eq("user_id", userId).limit(50),
  ]);
  const categories = (cats.data ?? []) as { id: string; name: string }[];
  const byName = new Map(categories.map((c) => [c.name, c.id]));
  const tripOpts = (trips.data ?? []).map((t) => ({ id: t.id as string, name: t.name as string, start: t.start_date as string, end: (t.end_date as string | null) ?? null, kind: t.kind as "personal" | "business" }));
  const knowledge = await knowledgeFor(db, userId);
  let done = 0;
  await Promise.all(rows.map(async (t) => {
    const raw = t.merchant_raw ?? t.merchant ?? "";
    try {
      const email = t.source_emails as unknown as { body_text: string } | null;
      const d = await ai.decide({
        merchant: raw, amount: Number(t.amount), currency: t.currency, snippet: compactBody(email?.body_text ?? "").slice(0, 1500),
        counterparty: t.counterparty_type ?? undefined, when: sgtWhen(t.occurred_at), paymentMethod: t.payment_method ?? undefined,
        keywordHint: keywordCategory(raw), utilityHint: isHouseholdUtility(raw), hasHousehold: !!hh.data?.length,
        knowledge: await knowledge({ merchantKey: t.merchant_key ?? merchantKey(raw), merchantRaw: raw, counterparty: t.counterparty_type ?? "unknown" }),
        trips: nearbyTrips(tripOpts, t.occurred_at),
      }, categories.map((c) => c.name));
      const ranks = d.categoryRanks?.length ? d.categoryRanks : d.category ? [d.category] : [];
      const prev = (t.suggestion as Record<string, unknown> | null) ?? {};
      const fill = !t.category_id && d.category ? byName.get(d.category) : undefined;
      await db.from("transactions").update({
        suggestion: { ...prev, ranks, ...(prev.category ? {} : { category: d.category }) },
        ...(fill ? { category_id: fill, classifier: ai.name, confidence: d.categoryConfidence } : {}),
      }).eq("id", t.id).eq("user_id", userId);
      done++;
    } catch (err) {
      console.error("backfillRanks", t.id, err);
    }
  }));
  return done;
}
