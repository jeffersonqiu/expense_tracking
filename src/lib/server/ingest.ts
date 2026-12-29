import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { IncomingEmail } from "../pipeline/types";
import { processEmail, type ProcessOutcome } from "../pipeline/process";
import { allocationForCategory, householdPotFor, tripBucketFor } from "../pipeline/categorize";
import { capturedAlready, findDuplicate, findSplit, last4Of, LOOKUP_WINDOW_MS, type ExistingTxn } from "../pipeline/dedupe";
import { OpenRouterHaiku } from "../ai/openrouter";
import { GuardedDecider } from "../ai/budget";
import { JevDecider } from "../ai/jev";
import type { Decider } from "../ai/types";
import { env } from "../env";
import { fxRate, toBase } from "./fx";
import { knowledgeFor } from "./knowledge";
import { mergeWiseLegs, settleWiseTopUps } from "./wise";
import { isTopUpTransfer } from "../pipeline/topups";
import { applyReversal, resolveHolds } from "./holds";
import type { Knowledge } from "../ai/types";

const BODY_LIMIT = 20_000;

function monthStartIso(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

/** Builds the AI decider for this request, or null when off / no key / over budget. */
export async function makeDecider(db: SupabaseClient, userId: string): Promise<Decider | null> {
  const key = env.openRouterKey();
  if (!key) return null;
  const settings = await db.from("app_settings").select("ai_enabled, ai_monthly_cap_usd").single();
  if (!settings.data?.ai_enabled) return null;
  const usage = await db.from("ai_usage").select("cost_usd").gte("created_at", monthStartIso());
  const spent = (usage.data ?? []).reduce((s, r) => s + Number(r.cost_usd), 0);
  const cap = Number(settings.data.ai_monthly_cap_usd);
  if (spent >= cap) return null;

  const holder: { current?: GuardedDecider } = {};
  const sink = GuardedDecider.sink(holder, async (c) => {
    await db.from("ai_usage").insert({
      user_id: userId, model: c.model, purpose: c.purpose,
      input_tokens: c.inputTokens, output_tokens: c.outputTokens, cost_usd: c.costUsd,
    });
  });
  // AI_DECIDER: "jev" (default: Jev decides, Haiku only extracts amounts) or "haiku".
  const haiku = new OpenRouterHaiku(key, sink);
  const inner = process.env.AI_DECIDER === "haiku" ? haiku : new JevDecider(key, sink, haiku);
  holder.current = new GuardedDecider(inner, spent, cap, true);
  return holder.current;
}

/** Card digits, for spends only (a card payment's digits are the card being paid). */
export function cardDigits(kind: string, paymentMethod: string | null | undefined): string | null {
  return kind === "spend" || kind === "refund" || kind === "hold" ? last4Of(paymentMethod) : null;
}

/** Rows that a new spend at `at` could be a second email of. */
export async function dedupeCandidates(db: SupabaseClient, userId: string, at: string, excludeId?: string): Promise<ExistingTxn[]> {
  const t = new Date(at).getTime();
  const near = await db.from("transactions")
    .select("id, occurred_at, amount, currency, source_role, merchant_key, merchant_raw, status, kind, payment_method")
    .eq("user_id", userId).is("duplicate_of", null).neq("status", "rejected").in("source_role", ["receipt", "rail"])
    .gte("occurred_at", new Date(t - LOOKUP_WINDOW_MS).toISOString()).lte("occurred_at", new Date(t + LOOKUP_WINDOW_MS).toISOString());
  if (near.error) throw near.error;
  // A top-up pairs only with its Wise transfer email, in mergeWiseLegs (never by amount here).
  const rows = (near.data ?? []).filter((r) => r.id !== excludeId && !isTopUpTransfer({
    kind: r.kind, role: r.source_role, merchantKey: r.merchant_key ?? "", merchantRaw: r.merchant_raw ?? "", paymentMethod: r.payment_method,
  }));
  // Paired = already has its counterpart of the other kind (receipt <-> alert) folded in.
  const dups = rows.length
    ? await db.from("transactions").select("duplicate_of, source_role").eq("user_id", userId).in("duplicate_of", rows.map((r) => r.id))
    : { data: [] as { duplicate_of: string; source_role: string }[] };
  const roleOf = new Map(rows.map((r) => [r.id as string, r.source_role as string]));
  const paired = new Set((dups.data ?? []).filter((x) => roleOf.get(x.duplicate_of) !== x.source_role).map((x) => x.duplicate_of as string));
  return rows.map((r) => ({
    id: r.id, occurredAt: r.occurred_at, amount: Number(r.amount), currency: r.currency, role: r.source_role,
    merchantKey: r.merchant_key ?? "", status: r.status, paired: paired.has(r.id), last4: cardDigits(r.kind, r.payment_method),
  }));
}

/** Folds card charges that together paid one receipt (see findSplit) into that receipt. */
export async function foldSplitCharges(db: SupabaseClient, userId: string, at: string): Promise<number> {
  const rows = await dedupeCandidates(db, userId, at);
  const t = new Date(at).getTime();
  let folded = 0;
  for (const r of rows) {
    if (r.role !== "receipt" || r.paired || Math.abs(new Date(r.occurredAt).getTime() - t) > 3 * 3600e3) continue;
    const parts = findSplit(r, rows);
    if (!parts) continue;
    const res = await db.rpc("fold_split", { keep: r.id, parts });
    if (res.error) throw res.error;
    folded++;
    for (const x of rows) if (parts.includes(x.id)) x.status = "rejected";
  }
  return folded;
}

export interface IngestResult {
  messageId: string;
  status: ProcessOutcome["status"] | "duplicate_email" | "error";
}

/** Processes one email for one user. Safe to call twice for the same message. */
export type KnowledgeLookup = (q: { merchantKey: string; merchantRaw: string; counterparty: string }) => Promise<Knowledge>;

export async function ingestEmail(
  db: SupabaseClient, userId: string, email: IncomingEmail, ai: Decider | null, knowledge?: KnowledgeLookup,
): Promise<IngestResult> {
  const existing = await db.from("source_emails").select("id").eq("user_id", userId).eq("gmail_message_id", email.messageId).maybeSingle();
  if (existing.data) return { messageId: email.messageId, status: "duplicate_email" };

  const [catRes, profileRes, ownHh, memberHh, tripsRes] = await Promise.all([
    db.from("categories").select("id, name").eq("user_id", userId).order("sort_order"),
    db.from("profiles").select("base_currency").eq("id", userId).single(),
    db.from("households").select("id").eq("owner_id", userId).limit(1),
    db.from("household_members").select("household_id").eq("user_id", userId).limit(1),
    db.from("trips").select("id, name, kind, start_date, end_date").eq("user_id", userId).order("start_date", { ascending: false }).limit(50),
  ]);
  // Merchants the user files the same way every time (e.g. one insurance policy): auto-filed, no Review.
  const rulesRes = await db.from("merchant_rules").select("merchant_key, category_id").eq("user_id", userId).eq("auto_accept", true).not("category_id", "is", null);
  const autoRules = new Map((rulesRes.data ?? []).map((r) => [r.merchant_key as string, r.category_id as string]));
  const householdId: string | null = ownHh.data?.[0]?.id ?? memberHh.data?.[0]?.household_id ?? null;
  const categories = catRes.data ?? [];
  const catByName = new Map(categories.map((c) => [c.name as string, c.id as string]));
  const base = (profileRes.data?.base_currency as string) ?? "SGD";

  const ctx = {
    categories: categories.map((c) => c.name as string),
    ai,
    hasHousehold: !!householdId,
    trips: (tripsRes.data ?? []).map((t) => ({ id: t.id as string, name: t.name as string, start: t.start_date as string, end: (t.end_date as string | null) ?? null, kind: (t.kind as "personal" | "business") ?? "personal" })),
    knowledge: knowledge ?? (ai ? await knowledgeFor(db, userId) : async () => ({ facts: [], examples: [] })),
  };

  let outcome: ProcessOutcome;
  try {
    outcome = await processEmail(email, ctx);
  } catch (err) {
    // AI failure or budget reached mid-way: retry with rules only.
    console.error("processEmail with AI failed", err);
    outcome = await processEmail(email, { ...ctx, ai: null });
  }

  const src = await db.from("source_emails").insert({
    user_id: userId,
    gmail_message_id: email.messageId,
    gmail_thread_id: email.threadId ?? null,
    from_address: email.from.slice(0, 300),
    subject: email.subject.slice(0, 500),
    received_at: email.date,
    body_text: email.text.slice(0, BODY_LIMIT),
    gmail_labels: email.labels,
    status: outcome.status,
    parser: outcome.parser,
    reason: outcome.reason,
  }).select("id").single();
  if (src.error) {
    // Unique violation = a parallel request already stored it.
    if (src.error.code === "23505") return { messageId: email.messageId, status: "duplicate_email" };
    throw src.error;
  }

  for (const [i, d] of outcome.drafts.entries()) {
    // A released hold cancels the original charge; nothing new to record.
    if (d.kind === "reversal") {
      const hit = await applyReversal(db, userId, d);
      await db.from("source_emails").update({ reason: hit ? "reversal applied" : "reversal: no matching charge" }).eq("id", src.data.id).eq("user_id", userId);
      continue;
    }
    const t = new Date(d.occurredAt).getTime();
    if (d.summary) {
      // Any row counts, rejected or folded in, so a spend you already handled isn't asked again.
      const seen = await db.from("transactions").select("occurred_at, amount, currency, merchant_key")
        .eq("user_id", userId)
        .gte("occurred_at", new Date(t - 4 * 86400e3).toISOString()).lte("occurred_at", new Date(t + 4 * 86400e3).toISOString());
      const rows = (seen.data ?? []).map((r) => ({ occurredAt: r.occurred_at, amount: Number(r.amount), currency: r.currency, merchantKey: r.merchant_key ?? "" }));
      if (capturedAlready(d, rows)) continue;
    }
    const topUp = isTopUpTransfer(d);
    const candidates = topUp ? [] : await dedupeCandidates(db, userId, d.occurredAt);
    const dup = findDuplicate({
      occurredAt: d.occurredAt, amount: d.amount, currency: d.currency, role: d.role, merchantKey: d.merchantKey,
      last4: cardDigits(d.kind, d.paymentMethod),
    }, candidates);

    const rate = await fxRate(db, d.currency, base, d.occurredAt);
    const ruleCat = d.kind === "spend" ? autoRules.get(d.merchantKey) : undefined;
    const ruleName = ruleCat ? categories.find((c) => c.id === ruleCat)?.name as string | undefined : undefined;
    if (ruleName) d.categoryName = ruleName;
    let allocation = allocationForCategory(d.categoryName, ruleName ? "personal" : d.allocation ?? "personal", !!householdId);
    if (allocation === "household" && !householdId) allocation = "personal";
    if (allocation === "shared" || (allocation === "trip" && (!d.tripId || ruleName))) allocation = "personal";
    const row = {
      user_id: userId,
      source_email_id: src.data.id,
      client_ref: `${email.messageId}:${i}`,
      occurred_at: d.occurredAt,
      amount: d.amount,
      currency: d.currency,
      fx_rate: rate,
      base_currency: base,
      base_amount: toBase(d.amount, rate),
      kind: d.kind,
      merchant_raw: d.merchantRaw.slice(0, 200),
      merchant: d.merchant,
      merchant_key: d.merchantKey,
      counterparty_type: d.counterpartyType,
      payment_method: d.paymentMethod ?? null,
      source_role: d.role,
      category_id: d.categoryName ? catByName.get(d.categoryName) ?? null : null,
      description: d.description ?? null,
      // A card bill payment and a Wise top-up move your own money: nothing to review.
      status: d.kind === "card_payment" || topUp || ruleName ? "confirmed" : "pending",
      ...(topUp || ruleName ? { reviewed_at: new Date().toISOString() } : {}),
      likely_duplicate_of: dup.action === "likely" ? dup.of : null,
      allocation,
      claim_status: allocation === "work" ? "to_claim" : null,
      household_id: allocation === "household" ? householdId : null,
      household_pot: allocation === "household" ? householdPotFor(d.categoryName) : null,
      giving_kind: allocation === "giving" ? d.givingKind ?? "adhoc" : null,
      project_id: null,
      suggestion: d.suggestion,
      trip_id: ruleName ? null : d.tripId,
      trip_bucket: d.tripId && !ruleName ? tripBucketFor(d.categoryName) : null,
      confidence: d.confidence,
      classifier: ruleName ? "rule" : d.classifier,
      needs_manual_amount: d.needsManualAmount,
    };
    const ins = await db.from("transactions").upsert(row, { onConflict: "user_id,client_ref", ignoreDuplicates: true }).select("id").maybeSingle();
    if (ins.error) throw ins.error;

    if (dup.action === "merge" && ins.data) {
      // One spend: the receipt's merchant and the bank's amount stay on one row.
      const m = await db.rpc("merge_duplicate", { a: ins.data.id, b: dup.with });
      if (m.error) throw m.error;
    } else if (ins.data) {
      // A receipt paid in parts (e.g. Grab's upfront fare + the rest after the ride).
      await foldSplitCharges(db, userId, d.occurredAt);
      // A Wise transfer and its bank top-up are one spend (even in different currencies).
      await mergeWiseLegs(db, userId, ins.data.id);
      // A final bill settles an earlier deposit hold from the same merchant.
      if (d.kind === "spend") await resolveHolds(db, userId);
    }
  }

  if (outcome.parser === "wise" || outcome.drafts.some((d) => /\bwise\b/.test(d.merchantKey))) {
    await settleWiseTopUps(db, userId);
  }
  return { messageId: email.messageId, status: outcome.status };
}
