import { frequentCategories, getContext } from "@/lib/server/context";
import { reparsePending } from "@/lib/server/reparse";
import { backfillRanks } from "@/lib/server/ranks";
import { adminClient } from "@/lib/supabase/admin";
import { Shell } from "../ui/Shell";
import { IconCheckCircle, IconSparkle } from "../ui/Icons";
import { Toast } from "../ui/Toast";
import { TxnForm, type TxnRow } from "../TxnForm";
import { Flash } from "../Flash";
import { suggestCategories } from "../actions";
import { ReviewQueue } from "./ReviewQueue";
import { money, sgtDate } from "@/lib/format";

export const maxDuration = 60;

export const metadata = { title: "Review · Expenses" };

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; done?: string }> }) {
  const flash = await searchParams;
  const { db, uid, profile, categories, households, projects, trips, adhocBuckets, pendingCount } = await getContext();
  await reparsePending(adminClient(), uid, profile?.base_currency ?? "SGD").catch((e) => console.error("reparsePending", e));
  // Older waiting spends get the AI's category ranking once (bounded so the page never hangs).
  await Promise.race([
    backfillRanks(adminClient(), uid).catch((e) => console.error("backfillRanks", e)),
    new Promise((r) => setTimeout(r, 9000)),
  ]);
  const { data } = await db
    .from("transactions")
    .select("*, source_emails(subject, from_address, body_text), shared_shares(person_name, amount, settled_at)")
    .eq("user_id", uid).eq("status", "pending").is("duplicate_of", null)
    .order("review_skipped_at", { ascending: true, nullsFirst: true }).order("occurred_at", { ascending: true }).limit(20);
  const rows = (data ?? []) as TxnRow[];
  // Possible duplicates, shown on both cards of the pair.
  const twinOf = new Map<string, string>();
  for (const r of rows) if (r.likely_duplicate_of) twinOf.set(r.id, r.likely_duplicate_of);
  const back = rows.length
    ? (await db.from("transactions").select("id, likely_duplicate_of").eq("user_id", uid).eq("status", "pending").is("duplicate_of", null)
        .in("likely_duplicate_of", rows.map((r) => r.id))).data ?? []
    : [];
  for (const b of back) if (!twinOf.has(b.likely_duplicate_of as string)) twinOf.set(b.likely_duplicate_of as string, b.id as string);
  const twinIds = [...new Set(twinOf.values())];
  const twins = twinIds.length
    ? new Map(((await db.from("transactions").select("id, merchant, merchant_raw, amount, currency, occurred_at").eq("user_id", uid).in("id", twinIds)).data ?? [])
        .map((t) => [t.id as string, `${t.merchant ?? t.merchant_raw ?? "Spend"} · ${money(t.amount, t.currency)} · ${sgtDate(t.occurred_at)}`]))
    : new Map<string, string>();
  const doneRow = flash.done && /^[0-9a-f-]{36}$/i.test(flash.done)
    ? (await db.from("transactions").select("id, merchant, status").eq("id", flash.done).eq("user_id", uid).maybeSingle()).data
    : null;
  const { data: recent } = await db.from("transactions")
    .select("id, merchant, amount, currency, kind, status, reviewed_at")
    .eq("user_id", uid).in("status", ["confirmed", "rejected"]).is("duplicate_of", null)
    .not("reviewed_at", "is", null).gte("reviewed_at", new Date(Date.now() - 12 * 3600e3).toISOString())
    .order("reviewed_at", { ascending: false }).limit(10);
  const frequent = await frequentCategories(db, uid);
  const empty = (
    <div className="empty-state">
      <IconCheckCircle />
      <h2>All caught up</h2>
    </div>
  );
  return (
    <Shell active="review" pending={pendingCount}>
      <Flash error={flash.error} ok={flash.ok} />
      {doneRow && (
        <Toast key={doneRow.id} message={`${doneRow.status === "confirmed" ? "Accepted" : "Rejected"} · ${doneRow.merchant ?? "spend"}`} undoId={doneRow.id} />
      )}
      <ReviewQueue
        empty={empty}
        total={pendingCount}
        action={rows.some((r) => !r.category_id && r.kind !== "transfer") ? (
          <form action={suggestCategories}><button className="btn icon plain" aria-label="Suggest categories" title="Suggest categories"><IconSparkle /></button></form>
        ) : undefined}
        recent={(recent ?? []).map((r) => ({ id: r.id, merchant: r.merchant ?? "Spend", amount: money(r.amount, r.currency), status: r.status as "confirmed" | "rejected" }))}
        items={rows.map((t) => ({
          id: t.id,
          skipped: !!(t as TxnRow & { review_skipped_at?: string | null }).review_skipped_at,
          merchant: t.merchant ?? t.merchant_raw ?? "Spend",
          amount: money(t.amount, t.currency),
          node: <TxnForm txn={t} twin={twinOf.has(t.id) ? twins.get(twinOf.get(t.id)!) : null} categories={categories} households={households} projects={projects} trips={trips} buckets={adhocBuckets} frequent={frequent} returnTo="/review" mode="review" />,
        }))}
      />
    </Shell>
  );
}
