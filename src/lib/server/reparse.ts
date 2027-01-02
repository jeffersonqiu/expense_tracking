import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { runParsers } from "../pipeline/parsers";
import { labelledAmount, plausibleAmount, senderName, ZERO_DECIMAL } from "../pipeline/text";
import { displayMerchant, merchantKey } from "../pipeline/categorize";
import { fxRate, toBase } from "./fx";
import { mergeWiseLegs, settleWiseTopUps } from "./wise";
import { applyReversal, resolveHolds } from "./holds";
import { cardDigits, dedupeCandidates, foldSplitCharges, ingestEmail } from "./ingest";
import { findDuplicate } from "../pipeline/dedupe";

/**
 * Spends waiting in Review that the AI read (no dedicated reader at the time)
 * are re-read when a reader now exists for that sender, e.g. Wise. Fixes the
 * amount, merchant and kind, and folds in the bank leg of the same money.
 * Your allocation/category choices on the card are kept.
 * Runs with the service client; every query is scoped to `userId`.
 */
export async function reparsePending(db: SupabaseClient, userId: string, base: string): Promise<number> {
  const { data } = await db.from("transactions")
    .select("id, source_email_id, allocation, needs_manual_amount, merchant_raw, source_emails!inner(id, from_address, subject, received_at, body_text, parser, gmail_message_id)")
    .eq("user_id", userId).eq("status", "pending").is("duplicate_of", null)
    .is("source_emails.parser", null).limit(30);
  let fixed = 0;
  for (const row of data ?? []) {
    const e = row.source_emails as unknown as { id: string; from_address: string; subject: string; received_at: string; body_text: string; gmail_message_id: string };
    const r = runParsers({ messageId: e.gmail_message_id, from: e.from_address, subject: e.subject, date: e.received_at, labels: [], text: e.body_text });
    if (r.type === "transaction" && (r.txns.some((t) => t.summary) || r.txns.length > 1)) {
      // An activity summary, or an email with more than one money movement (a BCA transfer
      // and its fee), that the AI read as one spend: read it again with the reader,
      // keeping only spends not captured already. Only pending rows get here.
      await db.from("transactions").delete().eq("id", row.id).eq("user_id", userId);
      await db.from("source_emails").delete().eq("id", e.id).eq("user_id", userId);
      await ingestEmail(db, userId, { messageId: e.gmail_message_id, from: e.from_address, subject: e.subject, date: e.received_at, labels: [], text: e.body_text }, null)
        .catch((err) => console.error("re-ingest summary", err));
      fixed++;
      continue;
    }
    if (r.type === "ignored" && r.reason === "payment request") {
      // An invoice is not spend; its payment comes as its own email. Kept as rejected.
      await db.from("transactions").update({ status: "rejected", likely_duplicate_of: null }).eq("id", row.id).eq("user_id", userId);
      await db.from("source_emails").update({ parser: r.parser, status: "ignored", reason: r.reason }).eq("id", e.id).eq("user_id", userId);
      fixed++;
      continue;
    }
    if (r.type === "ignored") {
      // A reader now knows this email isn't a spend (e.g. a Wise balance top-up).
      await db.from("transactions").delete().eq("id", row.id).eq("user_id", userId);
      await db.from("source_emails").update({ parser: r.parser, status: "ignored", reason: r.reason }).eq("id", e.id).eq("user_id", userId);
      fixed++;
      continue;
    }
    if (r.type !== "transaction" || r.txns.length !== 1) {
      // No reader for this sender: if the AI left the amount empty, take the amount the email labels.
      if (!row.needs_manual_amount) continue;
      const lab = labelledAmount(e.body_text);
      if (!lab) continue;
      const rate = await fxRate(db, lab.currency, base, e.received_at);
      const raw = row.merchant_raw && !row.merchant_raw.includes("@") ? row.merchant_raw : senderName(e.from_address);
      await db.from("transactions").update({
        amount: lab.amount, currency: lab.currency, fx_rate: rate, base_currency: base, base_amount: toBase(lab.amount, rate),
        merchant_raw: raw, merchant: displayMerchant(raw), merchant_key: merchantKey(raw), needs_manual_amount: false,
      }).eq("id", row.id).eq("user_id", userId);
      fixed++;
      continue;
    }
    const t = r.txns[0]!;
    const rate = await fxRate(db, t.currency, base, t.occurredAt);
    const key = merchantKey(t.merchantRaw);
    // A receipt with its bank alert folded in keeps the bank's amount and card.
    const bankLeg = t.role === "receipt"
      ? (await db.from("transactions").select("id").eq("user_id", userId).eq("duplicate_of", row.id).eq("source_role", "rail").limit(1)).data?.length
      : 0;
    const { error } = await db.from("transactions").update({
      ...(bankLeg ? {} : { amount: t.amount, currency: t.currency, fx_rate: rate, base_currency: base, base_amount: toBase(t.amount, rate), payment_method: t.paymentMethod ?? null }),
      kind: t.kind, merchant_raw: t.merchantRaw.slice(0, 200), merchant: displayMerchant(t.merchantRaw), merchant_key: key,
      counterparty_type: t.counterpartyType, source_role: t.role,
      description: t.description ?? null, needs_manual_amount: false,
      ...(t.kind === "card_payment" ? { status: "confirmed", reviewed_at: new Date().toISOString() } : {}),
    }).eq("id", row.id).eq("user_id", userId);
    if (error) {
      console.error("reparsePending", row.id, error);
      continue;
    }
    await db.from("source_emails").update({ parser: r.parser, status: "transaction", reason: null }).eq("id", e.id).eq("user_id", userId);
    fixed++;
    if (t.kind !== "card_payment") {
      // Now read properly (e.g. a bank alert the AI took for a receipt): fold in its other email.
      const dup = findDuplicate({ occurredAt: t.occurredAt, amount: t.amount, currency: t.currency, role: t.role, merchantKey: key, last4: cardDigits(t.kind, t.paymentMethod) },
        await dedupeCandidates(db, userId, t.occurredAt, row.id));
      if (dup.action === "merge") await db.rpc("merge_duplicate", { a: row.id, b: dup.with });
      else if (dup.action === "likely") await db.from("transactions").update({ likely_duplicate_of: dup.of }).eq("id", row.id).eq("user_id", userId);
      else await foldSplitCharges(db, userId, t.occurredAt);
    }
    if (t.kind === "card_payment") {
      // The bank's "paid" alert and the card's "payment received" are the same payment.
      const at = new Date(t.occurredAt).getTime();
      const twin = await db.from("transactions").select("id")
        .eq("user_id", userId).eq("kind", "card_payment").eq("currency", t.currency).eq("amount", t.amount)
        .is("duplicate_of", null).neq("status", "rejected").neq("id", row.id)
        .gte("occurred_at", new Date(at - 3 * 3600e3).toISOString()).lte("occurred_at", new Date(at + 3 * 3600e3).toISOString())
        .limit(1).maybeSingle();
      if (twin.data) await db.from("transactions").update({ status: "rejected", duplicate_of: twin.data.id }).eq("id", row.id).eq("user_id", userId);
    }
  }

  // Amounts misread under an older rule (e.g. "Rp59.400" stored as IDR 59.40): re-read with the
  // current readers. Only implausible amounts are touched, so an amount you corrected stays.
  const small = await db.from("transactions")
    .select("id, amount, currency, status, source_emails!inner(from_address, subject, received_at, body_text, gmail_message_id)")
    .eq("user_id", userId).in("currency", [...ZERO_DECIMAL]).lt("amount", 1000).is("duplicate_of", null)
    .gte("occurred_at", new Date(Date.now() - 180 * 86400e3).toISOString()).limit(60);
  for (const row of small.data ?? []) {
    if (plausibleAmount(Number(row.amount), row.currency)) continue;
    const e = row.source_emails as unknown as { from_address: string; subject: string; received_at: string; body_text: string; gmail_message_id: string };
    const r = runParsers({ messageId: e.gmail_message_id, from: e.from_address, subject: e.subject, date: e.received_at, labels: [], text: e.body_text });
    const fixedTxn = r.type === "transaction" && r.txns.length === 1 ? r.txns[0]! : null;
    const lab = fixedTxn ? { amount: fixedTxn.amount, currency: fixedTxn.currency } : labelledAmount(e.body_text);
    if (!lab || !plausibleAmount(lab.amount, lab.currency)) {
      await db.from("transactions").update({ needs_manual_amount: true }).eq("id", row.id).eq("user_id", userId);
      continue;
    }
    const rate = await fxRate(db, lab.currency, base, e.received_at);
    await db.from("transactions").update({
      amount: lab.amount, currency: lab.currency, fx_rate: rate, base_currency: base, base_amount: toBase(lab.amount, rate), needs_manual_amount: false,
    }).eq("id", row.id).eq("user_id", userId);
    fixed++;
  }

  // Wise emails the first version of the Wise reader wrongly skipped: read them again now.
  const skipped = await db.from("source_emails").select("id, gmail_message_id, gmail_thread_id, from_address, subject, received_at, body_text")
    .eq("user_id", userId).eq("parser", "wise").eq("status", "ignored").eq("reason", "not a transfer receipt")
    .gte("received_at", new Date(Date.now() - 14 * 86400e3).toISOString()).limit(20);
  for (const e of skipped.data ?? []) {
    const email = { messageId: e.gmail_message_id, threadId: e.gmail_thread_id ?? undefined, from: e.from_address, subject: e.subject, date: e.received_at, labels: [], text: e.body_text };
    if (runParsers(email).type !== "transaction") continue;
    await db.from("source_emails").delete().eq("id", e.id).eq("user_id", userId);
    const r = await ingestEmail(db, userId, email, null).catch((err) => { console.error("re-ingest wise", err); return null; });
    if (r?.status === "transaction") fixed++;
  }

  // UOB reversals the app used to ignore: apply them now (last 60 days), then settle holds.
  const revs = await db.from("source_emails").select("id, gmail_message_id, from_address, subject, received_at, body_text")
    .eq("user_id", userId).eq("parser", "uob").eq("status", "ignored").eq("reason", "card hold reversed")
    .gte("received_at", new Date(Date.now() - 60 * 86400e3).toISOString()).limit(40);
  for (const e of revs.data ?? []) {
    const r = runParsers({ messageId: e.gmail_message_id, from: e.from_address, subject: e.subject, date: e.received_at, labels: [], text: e.body_text });
    if (r.type !== "transaction" || r.txns[0]?.kind !== "reversal") continue;
    const hit = await applyReversal(db, userId, r.txns[0]);
    await db.from("source_emails").update({ status: "transaction", parser: "uob", reason: hit ? "reversal applied" : "reversal: no matching charge" })
      .eq("id", e.id).eq("user_id", userId);
    if (hit) fixed++;
  }
  // Reversals read before cents amounts were understood ("5720000.00 IDR" for 57,200): retry once.
  const missed = await db.from("source_emails").select("id, gmail_message_id, from_address, subject, received_at, body_text")
    .eq("user_id", userId).eq("parser", "uob").eq("status", "transaction").or("reason.is.null,reason.eq.reversal: no matching charge")
    .ilike("body_text", "%has been reversed%")
    .gte("received_at", new Date(Date.now() - 30 * 86400e3).toISOString()).limit(40);
  for (const e of missed.data ?? []) {
    const r = runParsers({ messageId: e.gmail_message_id, from: e.from_address, subject: e.subject, date: e.received_at, labels: [], text: e.body_text });
    if (r.type !== "transaction" || r.txns[0]?.kind !== "reversal") continue;
    const hit = await applyReversal(db, userId, r.txns[0]);
    await db.from("source_emails").update({ reason: hit ? "reversal applied" : "reversal: no match" }).eq("id", e.id).eq("user_id", userId);
    if (hit) fixed++;
  }
  fixed += await resolveHolds(db, userId);
  fixed += await settleWiseTopUps(db, userId);

  // Fold Wise transfers and their bank top-ups that are both still around (new or just re-read).
  const wiseRows = await db.from("transactions").select("id")
    .eq("user_id", userId).eq("status", "pending").is("duplicate_of", null).ilike("merchant_key", "%wise%").limit(40);
  for (const w of wiseRows.data ?? []) if (await mergeWiseLegs(db, userId, w.id)) fixed++;
  return fixed;
}
