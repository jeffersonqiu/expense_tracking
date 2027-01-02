"use server";

import { isRedirectError } from "next/dist/client/components/redirect-error";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getContext } from "@/lib/server/context";
import { adminClient } from "@/lib/supabase/admin";
import { fxRate, toBase } from "@/lib/server/fx";
import { newIngestKey } from "@/lib/server/security";
import { fromLocalInput } from "@/lib/format";
import { keywordCategory, merchantKey, displayMerchant, isHouseholdUtility, tripBucketFor, householdPotFor, allocationForCategory } from "@/lib/pipeline/categorize";
import { knowledgeFor } from "@/lib/server/knowledge";
import { learnForUser } from "@/lib/server/learn";
import { nearbyTrips, sgtWhen } from "@/lib/pipeline/process";
import { makeDecider } from "@/lib/server/ingest";

const KINDS = ["spend", "refund", "investment", "transfer", "income", "card_payment", "hold"] as const;
const ALLOCATIONS = ["personal", "work", "trip", "household", "giving", "investment", "adhoc"] as const;
const CLAIM = ["to_claim", "submitted", "reimbursed"] as const;

/** Send the user back to a page with a readable message (server actions must not crash the page). */
function back(path: string, msg: string, kind: "error" | "ok" = "error"): never {
  const safe = path.startsWith("/") && !path.startsWith("//") ? path.split("?")[0]! : "/";
  redirect(`${safe}?${kind}=${encodeURIComponent(msg)}`);
}

function str(fd: FormData, k: string): string {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const optId = z.string().regex(ID).optional().or(z.literal(""));

const TxnForm = z.object({
  id: optId,
  decision: z.enum(["accept", "reject", "save", "restore"]).default("accept"),
  occurred_at: z.string(),
  // numeric(14,2) holds up to 999,999,999,999.99 (large IDR/JPY amounts are normal)
  amount: z.coerce.number().min(0).max(999_999_999_999),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  kind: z.enum(KINDS),
  merchant: z.string().trim().transform((v) => v.slice(0, 120)),
  category_id: optId,
  allocation: z.enum(ALLOCATIONS),
  claim_status: z.enum(CLAIM).optional().or(z.literal("")),
  household_id: optId,
  household_pot: z.enum(["allowance", "bills", "settle"]).optional().or(z.literal("")),
  giving_kind: z.enum(["parents", "regular", "adhoc"]).optional().or(z.literal("")),
  adhoc_bucket_id: z.string().regex(ID).optional().or(z.literal("")).or(z.literal("__new")),
  new_bucket_name: z.string().trim().max(60).optional(),
  project_id: z.string().regex(ID).optional().or(z.literal("")).or(z.literal("__new")),
  new_project_name: z.string().trim().max(80).optional(),
  trip_id: z.string().regex(ID).optional().or(z.literal("")).or(z.literal("__new")),
  new_trip_name: z.string().trim().max(80).optional(),
  new_trip_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  new_trip_kind: z.enum(["personal", "business"]).optional(),
  new_trip_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  trip_bucket: z.enum(["daily", "transport", "hotels"]).optional().or(z.literal("")),
  description: z.string().transform((v) => v.slice(0, 500)).optional(),
  return_to: z.string().optional(),
});

const FIELD_LABELS: Record<string, string> = {
  amount: "Amount", currency: "Currency (3 letters, e.g. SGD)", kind: "Type", merchant: "Merchant",
  category_id: "Category", allocation: "Allocation", claim_status: "Claim status", household_id: "Household",
  household_pot: "Household pot", giving_kind: "Giving type", adhoc_bucket_id: "Bucket", new_bucket_name: "Bucket name", project_id: "Project", new_project_name: "Project name", trip_id: "Trip", new_trip_name: "Trip name", new_trip_start: "Trip start", new_trip_end: "Trip end", trip_bucket: "Trip bucket",
  occurred_at: "Date", id: "Transaction", decision: "Action",
};

/** Accept / reject / save one transaction (also creates manual ones when id is empty). */
export async function saveTransaction(fd: FormData) {
  if (fd.get("decision") === "merge") {
    const r = await mergeTxn(str(fd, "id"));
    if (!r.ok) back("/review", r.error);
    back("/review", "Merged", "ok");
  }
  await saveTxn(fd, false);
}

/**
 * Review: fold a spend flagged as a possible duplicate into its twin (receipt's merchant,
 * bank's amount). Returns the row kept; it stays in Review if it is still waiting.
 */
async function mergeTxn(id: string): Promise<{ ok: true; kept: string } | { ok: false; error: string }> {
  if (!ID.test(id)) return { ok: false, error: "Unknown spend." };
  const { db, uid } = await getContext();
  const row = await db.from("transactions").select("likely_duplicate_of").eq("id", id).eq("user_id", uid).eq("status", "pending").maybeSingle();
  // Either card of a flagged pair can be merged.
  const other = (row.data?.likely_duplicate_of as string | null | undefined)
    ?? (row.data ? (await db.from("transactions").select("id").eq("user_id", uid).eq("likely_duplicate_of", id).neq("status", "rejected").limit(1).maybeSingle()).data?.id : null);
  if (!other) return { ok: false, error: "Nothing to merge." };
  const m = await db.rpc("merge_duplicate", { a: id, b: other });
  if (m.error || !m.data) {
    console.error("merge_duplicate", m.error);
    return { ok: false, error: "Couldn't merge." };
  }
  const kept = m.data as string;
  // Mark the folded-in row as your decision, so Undo can bring it back.
  await db.from("transactions").update({ reviewed_at: new Date().toISOString() })
    .eq("user_id", uid).in("id", [id, other]).neq("id", kept).not("duplicate_of", "is", null);
  revalidatePath("/");
  return { ok: true, kept };
}

export async function mergeInline(id: string): Promise<{ ok: true; kept: string } | { ok: false; error: string }> {
  try {
    return await mergeTxn(id);
  } catch (e) {
    return { ok: false, error: messageFrom(e) };
  }
}

/**
 * Review card decision without a page reload: the review queue hides the card
 * straight away and calls this in the background. Errors come back as text.
 */
export async function reviewInline(fd: FormData): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    return { ok: true, id: await saveTxn(fd, true) };
  } catch (e) {
    return { ok: false, error: messageFrom(e) };
  }
}

/** Undo from the review queue, without a page reload. */
/** Review: send a waiting spend to the back of the queue (skip = true) or back to its place. */
export async function skipInline(id: string, skip: boolean): Promise<{ ok: boolean; error?: string }> {
  if (!ID.test(id)) return { ok: false, error: "Unknown spend." };
  const { db, uid } = await getContext();
  const { error } = await db.from("transactions").update({ review_skipped_at: skip ? new Date().toISOString() : null })
    .eq("id", id).eq("user_id", uid).eq("status", "pending");
  if (error) { console.error("skipInline", error); return { ok: false, error: "Couldn't skip." }; }
  return { ok: true };
}

/** Review: create a trip from the card before accepting the spend. */
export async function createTripInline(input: { name: string; kind: string; start: string; end: string }):
  Promise<{ ok: true; id: string; label: string } | { ok: false; error: string }> {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const name = (input.name ?? "").trim().slice(0, 80);
  if (!name) return { ok: false, error: "Trip name needed." };
  if (!day.test(input.start)) return { ok: false, error: "Start date needed." };
  const end = day.test(input.end) ? input.end : null;
  if (end && end < input.start) return { ok: false, error: "End is before start." };
  const kind = input.kind === "business" ? "business" : "personal";
  const { db, uid } = await getContext();
  const { data, error } = await db.from("trips").insert({ user_id: uid, name, kind, start_date: input.start, end_date: end }).select("id").single();
  if (error) {
    console.error("createTripInline", error);
    return { ok: false, error: error.code === "23505" ? "That trip already exists." : "Couldn't create the trip." };
  }
  revalidatePath("/trips");
  const { tripDates } = await import("@/lib/server/trips");
  return { ok: true, id: data.id, label: `${name} · ${tripDates({ start_date: input.start, end_date: end })}${kind === "business" ? " · Business" : ""}` };
}

export async function undoInline(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await undoTxn(id);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: messageFrom(e) };
  }
}

function messageFrom(e: unknown): string {
  if (isRedirectError(e)) {
    const msg = new URL(getURLFromRedirectError(e), "http://x").searchParams.get("error");
    if (msg) return msg;
  }
  console.error("inline review", e);
  return "That didn't save. Please try again.";
}

async function saveTxn(fd: FormData, inline: boolean): Promise<string> {
  const { db, uid, profile, categories, projects, trips, households } = await getContext();
  const returnTo = str(fd, "return_to") || "/review";
  const parsed = TxnForm.safeParse(Object.fromEntries(fd));
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => FIELD_LABELS[String(i.path[0])] ?? String(i.path[0])))];
    console.error("saveTransaction validation", parsed.error.issues);
    back(returnTo, `Please check: ${fields.join(", ")}.`);
  }
  const f = parsed.data;
  const occurred = fromLocalInput(f.occurred_at);
  if (!occurred) back(returnTo, "Please enter a valid date and time.");
  const base = profile?.base_currency ?? "SGD";
  const rate = await fxRate(adminClient(), f.currency, base, occurred);
  // Settle-up is always household and Interest never is, whichever allocation was tapped.
  const chosenCat = categories.find((c) => c.id === f.category_id)?.name ?? null;
  const allocation = allocationForCategory(chosenCat, f.allocation, households.length > 0) as typeof f.allocation;
  if (allocation === "household" && !f.household_id) f.household_id = households[0]?.id ?? "";
  const key = merchantKey(f.merchant || "manual");

  if (allocation === "household" && !f.household_id) back(returnTo, "No household yet.");

  // Trip: required for a Trip spend, optional for Work (business trips). A new trip can start right from the card.
  let tripId: string | null = null;
  if (allocation === "trip" || allocation === "work") {
    if (f.trip_id === "__new" && f.new_trip_name) {
      const start = f.new_trip_start || occurred.slice(0, 10);
      const end = f.new_trip_end || null;
      if (end && end < start) back(returnTo, "The trip's end date is before its start date.");
      const kind = allocation === "work" ? "business" : f.new_trip_kind ?? "personal";
      const nt = await db.from("trips").insert({ user_id: uid, name: f.new_trip_name, kind, start_date: start, end_date: end }).select("id").single();
      if (nt.error) {
        console.error("create trip", nt.error);
        back(returnTo, nt.error.code === "23505" ? "That trip already exists." : "Couldn't create that trip.");
      }
      tripId = nt.data.id;
    } else if (f.trip_id && trips.some((t) => t.id === f.trip_id)) tripId = f.trip_id;
  }
  if (allocation === "trip" && !tripId && f.decision !== "reject") back(returnTo, "Pick the trip (or name a new one).");

  // Household pot follows the category. Renovations and other one-off projects are Ad hoc.
  const pot = allocation === "household" ? householdPotFor(chosenCat) : null;
  const givingKind = allocation === "giving" ? f.giving_kind || "adhoc" : null;
  // Ad hoc bucket (a new one can be named right from the card).
  let bucketId: string | null = null;
  if (allocation === "adhoc") {
    if (f.adhoc_bucket_id === "__new" && f.new_bucket_name) {
      const nb = await db.from("adhoc_buckets").upsert({ user_id: uid, name: f.new_bucket_name, sort_order: 50 }, { onConflict: "user_id,name" }).select("id").single();
      if (nb.error) {
        console.error("create bucket", nb.error);
        back(returnTo, "Couldn't create that bucket.");
      }
      bucketId = nb.data.id;
    } else if (f.adhoc_bucket_id && f.adhoc_bucket_id !== "__new") bucketId = f.adhoc_bucket_id;
  }
  const projectId: string | null = null;

  const fields = {
    occurred_at: occurred,
    amount: f.amount,
    currency: f.currency,
    fx_rate: rate,
    base_currency: base,
    base_amount: toBase(f.amount, rate),
    // Giving money away is spending, even when the email showed it as a transfer (e.g. Wise to your own account for your parents).
    kind: allocation === "investment" ? "investment" : allocation === "giving" && f.kind === "transfer" ? "spend" : f.kind,
    merchant: f.merchant ? displayMerchant(f.merchant) : null,
    merchant_key: key,
    // Giving is filed by branch, not category: keep the category as Giving for reports.
    category_id: allocation === "giving" ? categories.find((c) => c.name === "Giving")?.id ?? null
      : allocation === "investment" ? categories.find((c) => c.name === "Invest")?.id ?? null : f.category_id || null,
    allocation,
    claim_status: allocation === "work" ? f.claim_status || "to_claim" : null,
    household_id: allocation === "household" ? f.household_id || null : null,
    household_pot: pot,
    giving_kind: givingKind,
    adhoc_bucket_id: bucketId,
    project_id: projectId,
    trip_id: tripId,
    trip_bucket: tripId ? tripBucketFor(chosenCat) : null,
    ...(allocation === "trip" && !tripId ? { allocation: "personal" } : {}),
    description: f.description || null,
    needs_manual_amount: false,
    status: f.decision === "reject" ? "rejected" : f.decision === "accept" ? "confirmed" : f.decision === "restore" ? "pending" : undefined,
    // Including or restoring a spend that was set aside as a duplicate makes it count again.
    ...(f.decision === "accept" || f.decision === "restore" ? { duplicate_of: null } : {}),
    ...(f.decision === "accept" || f.decision === "reject" ? { likely_duplicate_of: null } : {}),
    reviewed_at: f.decision === "save" ? undefined : f.decision === "restore" ? null : new Date().toISOString(),
  };

  let id = f.id || "";
  const before = id
    ? (await db.from("transactions")
        .select("suggestion, merchant_raw, merchant, counterparty_type, payment_method, occurred_at, category_id, allocation, household_pot, classifier, confidence, source_emails(body_text)")
        .eq("id", id).eq("user_id", uid).maybeSingle()).data
    : null;
  if (id) {
    const { error } = await db.from("transactions").update(fields).eq("id", id).eq("user_id", uid);
    if (error) {
      console.error("saveTransaction update", error);
      back(returnTo, "Could not save that transaction.");
    }
  } else {
    const ins = await db.from("transactions").insert({
      ...fields,
      status: f.decision === "reject" ? "rejected" : "confirmed",
      user_id: uid,
      client_ref: `manual:${randomUUID()}`,
      source_role: "manual",
      merchant_raw: f.merchant || null,
      classifier: "manual",
    }).select("id").single();
    if (ins.error) {
      console.error("saveTransaction insert", ins.error);
      back(returnTo, "Could not save that transaction.");
    }
    id = ins.data.id;
  }

  // Log the decision for the learning loop (what was suggested vs what you chose).
  if ((before || !f.id) && f.decision !== "restore") {
    const catName = (cid: string | null | undefined) => categories.find((c) => c.id === cid)?.name ?? null;
    type Sug = { category?: string | null; allocation?: string | null; pot?: string | null; trip?: string | null; bucket?: string | null; confidence?: Record<string, number>; source?: string };
    const suggested: Sug = (before?.suggestion as Sug | null) ?? (before ? {
      category: catName(before.category_id), allocation: before.allocation, pot: before.household_pot,
      confidence: { category: Number(before.confidence ?? 0) }, source: before.classifier ?? "unknown",
    } : {});
    const finalCategory = allocation === "giving" ? "Giving" : allocation === "investment" ? "Invest" : catName(f.category_id || null);
    const finalAllocation = allocation;
    const finalPot = pot ?? givingKind; // household pot, or the giving branch
    const email = before?.source_emails as unknown as { body_text?: string } | null;
    const { error: logErr } = await db.from("decision_log").insert({
      user_id: uid,
      transaction_id: id,
      decision: f.decision,
      merchant: (before?.merchant_raw ?? before?.merchant ?? f.merchant) || null,
      merchant_key: key,
      amount: f.amount,
      currency: f.currency,
      occurred_at: occurred,
      local_time: sgtWhen(occurred),
      counterparty_type: before?.counterparty_type ?? null,
      payment_method: before?.payment_method ?? null,
      snippet: email?.body_text?.replace(/\s+/g, " ").slice(0, 400) ?? f.description ?? null,
      suggested,
      final_category: finalCategory,
      final_kind: f.kind,
      final_allocation: finalAllocation,
      final_pot: finalPot,
      final_project: null,
      corrected_category: !!f.id && f.decision !== "reject" && allocation !== "giving" && allocation !== "investment" && (suggested.category ?? null) !== finalCategory,
      corrected_allocation: !!f.id && f.decision !== "reject" && (suggested.allocation ?? "personal") !== finalAllocation,
      corrected_pot: !!f.id && f.decision !== "reject" && (finalAllocation === "household" || finalAllocation === "giving") && (suggested.pot ?? null) !== finalPot,
      final_trip: tripId ? trips.find((t) => t.id === tripId)?.name ?? null : null,
      final_trip_bucket: tripId ? tripBucketFor(chosenCat) : null,
      corrected_trip: !!f.id && f.decision !== "reject" && (suggested.trip ?? null) !== tripId,
    });
    if (logErr) console.error("decision_log", logErr);
  }

  if (inline) return id;
  revalidatePath("/", "layout");
  // From the review queue: come back with a short-lived Undo toast for this decision.
  if (f.decision === "restore") back("/review", "Back in Review", "ok");
  if (returnTo === "/review" && f.decision !== "save") redirect(`/review?done=${id}`);
  if (f.return_to?.startsWith("/") && !f.return_to.startsWith("//")) redirect(f.return_to);
  return id;
}

/** "lunch 12.50 grab" or "12 kopi" -> confirmed manual spend (cash etc.). */
export async function quickAdd(fd: FormData) {
  const { db, uid, profile, categories } = await getContext();
  const text = str(fd, "text").slice(0, 200);
  const m = /(\d+(?:\.\d{1,2})?)/.exec(text);
  if (!m) return;
  const amount = Number(m[1]);
  const words = text.replace(m[0], " ").replace(/\s+/g, " ").trim();
  const catName = keywordCategory(words);
  const cat = categories.find((c) => c.name === catName) ?? null;
  const base = profile?.base_currency ?? "SGD";
  await db.from("transactions").insert({
    user_id: uid,
    client_ref: `quick:${randomUUID()}`,
    occurred_at: new Date().toISOString(),
    amount,
    currency: base,
    fx_rate: 1,
    base_currency: base,
    base_amount: amount,
    kind: "spend",
    merchant: words || "Cash",
    merchant_raw: words || "Cash",
    merchant_key: merchantKey(words || "cash"),
    source_role: "manual",
    payment_method: str(fd, "payment") || "Cash",
    category_id: cat?.id ?? null,
    status: cat ? "confirmed" : "pending",
    classifier: "manual",
  });
  revalidatePath("/", "layout");
}

export async function setClaimStatus(fd: FormData) {
  const { db, uid } = await getContext();
  const st = z.enum(CLAIM).safeParse(str(fd, "status"));
  if (!st.success) back("/balances", "Unknown claim status.");
  const status = st.data;
  const ids = fd.getAll("id").filter((x): x is string => typeof x === "string" && ID.test(x));
  if (!ids.length) back("/balances", "Nothing selected.");
  const { error } = await db.from("transactions").update({ claim_status: status }).in("id", ids).eq("user_id", uid).eq("allocation", "work");
  if (error) { console.error("setClaimStatus", error); back("/balances", "Couldn't update claims."); }
  revalidatePath("/", "layout");
  back("/balances", `${ids.length} marked ${status === "reimbursed" ? "reimbursed" : status === "submitted" ? "submitted" : "to claim"}`, "ok");
}

export async function settleShare(fd: FormData) {
  const { db, uid } = await getContext();
  const id = str(fd, "id");
  const undo = str(fd, "undo") === "1";
  await db.from("shared_shares").update({ settled_at: undo ? null : new Date().toISOString() }).eq("id", id).eq("user_id", uid);
  revalidatePath("/balances");
}

export async function markReimbursed(fd: FormData) {
  const { db } = await getContext();
  const ids = fd.getAll("id").filter((x): x is string => typeof x === "string");
  const undo = str(fd, "undo") === "1";
  if (ids.length) await db.rpc("mark_household_reimbursed", { tx_ids: ids, reimbursed: !undo });
  revalidatePath("/household");
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export async function createIngestKey(_prev: unknown, fd: FormData): Promise<{ key?: string; scope?: string; error?: string }> {
  const { db, uid } = await getContext();
  const scope = str(fd, "scope") === "sheet" ? "sheet" : "ingest";
  const label = str(fd, "label").slice(0, 60) || (scope === "sheet" ? "Sheet" : "Apps Script");
  const k = newIngestKey();
  const { error } = await adminClient().from("ingest_keys").insert({ user_id: uid, label, key_hash: k.hash, key_prefix: k.prefix, scope });
  void db;
  if (error) return { error: "Could not create key" };
  revalidatePath("/settings");
  return { key: k.key, scope };
}

export async function revokeIngestKey(fd: FormData) {
  const { db, uid } = await getContext();
  const id = str(fd, "id");
  await db.from("ingest_keys").update({ revoked_at: new Date().toISOString() }).eq("id", id).eq("user_id", uid);
  revalidatePath("/settings");
}

export async function updateAiSettings(fd: FormData) {
  const { db, profile } = await getContext();
  if (!profile?.is_owner) back("/settings", "Only the owner can change AI settings.");
  const capRes = z.coerce.number().min(0).max(50).safeParse(str(fd, "cap"));
  if (!capRes.success) back("/settings", "The monthly cap must be between 0 and 50 USD.");
  const cap = capRes.data;
  await db.from("app_settings").update({ ai_enabled: fd.get("enabled") === "on", ai_monthly_cap_usd: cap, updated_at: new Date().toISOString() }).eq("id", true);
  revalidatePath("/settings");
}

export async function inviteEmail(fd: FormData) {
  const { db, uid, profile, households } = await getContext();
  if (!profile?.is_owner) back("/settings", "Only the owner can invite people.");
  const emailRes = z.string().email().safeParse(str(fd, "email").toLowerCase());
  if (!emailRes.success) back("/settings", "That doesn't look like an email address.");
  const email = emailRes.data;
  const hh = fd.get("household") === "on" ? households.find((h) => h.owner_id === uid) ?? null : null;
  const { error } = await db.from("allowed_emails").upsert({ email, invited_by: uid, household_id: hh?.id ?? null });
  if (error) {
    console.error("inviteEmail", error);
    back("/settings", "Could not save the invite.");
  }
  if (hh) {
    // Already signed in before? Add them to the household now.
    const p = await db.from("profiles").select("id").eq("email", email).maybeSingle();
    if (p.data) await db.from("household_members").upsert({ household_id: hh.id, user_id: p.data.id });
  }
  revalidatePath("/settings");
  back("/settings", `Invited ${email}`, "ok");
}

export async function removeInvite(fd: FormData) {
  const { db, profile } = await getContext();
  if (!profile?.is_owner) back("/settings", "Only the owner can remove invites.");
  await db.from("allowed_emails").delete().eq("email", str(fd, "email"));
  revalidatePath("/settings");
}

export async function saveHousehold(fd: FormData) {
  const { db, uid } = await getContext();
  const name = str(fd, "name").slice(0, 60) || "Household";
  const budgetRes = z.coerce.number().min(0).max(1_000_000).safeParse(str(fd, "budget") || "800");
  if (!budgetRes.success) back("/settings", "Budget must be a number.");
  const id = str(fd, "id");
  const { error } = id
    ? await db.from("households").update({ name, monthly_budget: budgetRes.data }).eq("id", id).eq("owner_id", uid)
    : await db.from("households").insert({ name, monthly_budget: budgetRes.data, owner_id: uid });
  if (error) {
    console.error("saveHousehold", error);
    back("/settings", "Could not save the household.");
  }
  revalidatePath("/", "layout");
  back("/settings", "Household saved.", "ok");
}

export async function addHouseholdMember(fd: FormData) {
  const { db, uid } = await getContext();
  const hid = str(fd, "household_id");
  const emailRes = z.string().email().safeParse(str(fd, "email").toLowerCase());
  if (!emailRes.success) back("/settings", "That doesn't look like an email address.");
  const email = emailRes.data;
  const owns = await db.from("households").select("id, name").eq("id", hid).eq("owner_id", uid).maybeSingle();
  if (!owns.data) back("/settings", "You can only add members to your own household.");
  const p = await db.from("profiles").select("id").eq("email", email).maybeSingle();
  if (p.data) {
    await db.from("household_members").upsert({ household_id: hid, user_id: p.data.id });
    revalidatePath("/settings");
    back("/settings", `${email} added to ${owns.data.name}.`, "ok");
  }
  // Not signed in yet: attach the household to their invite so they join on first sign-in.
  const inv = await db.from("allowed_emails").update({ household_id: hid }).eq("email", email).select("email");
  if (!inv.data?.length) back("/settings", `Invite ${email} first (under "Who can sign in"), ticking "Add to household".`);
  revalidatePath("/settings");
  back("/settings", `${email} added to ${owns.data.name}`, "ok");
}

export async function addCategory(fd: FormData) {
  const { db, uid } = await getContext();
  const name = str(fd, "name").slice(0, 40);
  if (name) await db.from("categories").insert({ user_id: uid, name });
  revalidatePath("/settings");
}

export async function setAutoAccept(fd: FormData) {
  const { db, uid } = await getContext();
  await db.from("merchant_rules").update({ auto_accept: str(fd, "on") === "1" }).eq("user_id", uid).eq("merchant_key", str(fd, "merchant_key"));
  revalidatePath("/settings");
}

/** Turn an email the app skipped into a pending draft to fill in. */
export async function promoteEmail(fd: FormData) {
  const { db, uid, profile } = await getContext();
  const id = str(fd, "id");
  const src = await db.from("source_emails").select("id, received_at, from_address, subject").eq("id", id).eq("user_id", uid).single();
  if (src.error) back("/missed", "That email could not be found.");
  const base = profile?.base_currency ?? "SGD";
  const tx = await db.from("transactions").insert({
    user_id: uid,
    source_email_id: id,
    client_ref: `promoted:${id}`,
    occurred_at: src.data.received_at,
    amount: 0,
    currency: base,
    base_currency: base,
    kind: "spend",
    merchant: displayMerchant(src.data.from_address.replace(/<.*>/, "").trim() || src.data.from_address),
    merchant_key: merchantKey(src.data.from_address),
    source_role: "receipt",
    status: "pending",
    classifier: "manual",
    needs_manual_amount: true,
  }).select("id").single();
  if (tx.error) back("/missed", "Couldn't create a draft.");
  redirect(`/transactions/${tx.data.id}`);
}

/** Fill in categories for pending spends that don't have one yet (memory -> rules -> AI). */
export async function suggestCategories() {
  const { db, uid, categories, households, trips } = await getContext();
  const tripOpts = trips.map((t) => ({ id: t.id, name: t.name, start: t.start_date, end: t.end_date, kind: t.kind }));
  const { data } = await db.from("transactions")
    .select("id, merchant, merchant_raw, merchant_key, amount, currency, occurred_at, counterparty_type, payment_method, kind, source_emails(body_text)")
    .eq("user_id", uid).eq("status", "pending").is("duplicate_of", null).is("category_id", null)
    .neq("kind", "transfer").order("occurred_at").limit(20);
  const rows = data ?? [];
  if (rows.length === 0) back("/review", "Every waiting spend already has a category.", "ok");

  const admin = adminClient();
  const ai = await makeDecider(admin, uid).catch(() => null);
  if (!ai) back("/review", "AI is off or over budget.");
  const knowledge = await knowledgeFor(admin, uid);
  const byName = new Map(categories.map((c) => [c.name, c.id]));
  const hasHousehold = households.length > 0;
  let filled = 0;
  let aiFailed = false;

  const one = async (t: (typeof rows)[number]) => {
    const raw = t.merchant_raw ?? t.merchant ?? "";
    try {
      const email = t.source_emails as unknown as { body_text: string } | null;
      const d = await ai.decide({
        merchant: raw, amount: Number(t.amount), currency: t.currency, snippet: email?.body_text?.slice(0, 1500) ?? "",
        counterparty: t.counterparty_type ?? undefined, when: sgtWhen(t.occurred_at), paymentMethod: t.payment_method ?? undefined,
        keywordHint: keywordCategory(raw), utilityHint: isHouseholdUtility(raw), hasHousehold,
        knowledge: await knowledge({ merchantKey: t.merchant_key ?? merchantKey(raw), merchantRaw: raw, counterparty: t.counterparty_type ?? "unknown" }),
        trips: nearbyTrips(tripOpts, t.occurred_at),
      }, categories.map((c) => c.name));
      const catId = d.allocation === "giving" ? byName.get("Giving") : d.allocation === "investment" ? byName.get("Invest") : d.category ? byName.get(d.category) : undefined;
      if (!catId) return;
      const base = allocationForCategory(d.category, d.allocation === "household" && !hasHousehold ? "personal" : d.allocation ?? "personal", hasHousehold);
      const allocation = d.trip && base === "personal" && !d.category?.match(/^(Settle-up|Interest)$/) ? "trip" : base;
      const pot = allocation === "household" ? householdPotFor(d.category)
        : allocation === "giving" ? d.givingKind ?? "adhoc" : null;
      const suggestion = {
        category: d.category, allocation, pot, source: ai.name, trip: d.trip ?? null, bucket: d.trip ? d.bucket ?? "daily" : null,
        ...(d.categoryRanks?.length ? { ranks: d.categoryRanks } : {}),
        confidence: { category: d.categoryConfidence, allocation: d.allocationConfidence, pot: d.potConfidence, trip: d.tripConfidence ?? 0 },
      };
      await db.from("transactions").update({
        category_id: catId, allocation, household_pot: allocation === "household" ? pot : null,
        giving_kind: allocation === "giving" ? pot : null,
        household_id: allocation === "household" ? households[0]!.id : null,
        claim_status: allocation === "work" ? "to_claim" : null,
        classifier: ai.name, confidence: d.categoryConfidence, suggestion,
        trip_id: d.trip ?? null, trip_bucket: d.trip ? tripBucketFor(d.category) : null,
      }).eq("id", t.id).eq("user_id", uid);
      filled++;
    } catch (err) {
      console.error("suggestCategories AI", err);
      aiFailed = true;
    }
  };

  for (let i = 0; i < rows.length; i += 5) await Promise.all(rows.slice(i, i + 5).map(one));
  revalidatePath("/review");
  back("/review", `${filled} of ${rows.length} suggested${aiFailed ? " · some failed" : ""}`, filled ? "ok" : "error");
}

/** Put an accepted/rejected spend back into the review queue. */
export async function undoReview(fd: FormData) {
  const merchant = await undoTxn(str(fd, "id"));
  revalidatePath("/", "layout");
  back("/review", `${merchant ?? "Spend"} is back in Review.`, "ok");
}

async function undoTxn(id: string): Promise<string | null> {
  const { db, uid } = await getContext();
  let { data, error } = await db.from("transactions")
    .update({ status: "pending", reviewed_at: null, likely_duplicate_of: null })
    .eq("id", id).eq("user_id", uid).in("status", ["confirmed", "rejected"]).is("duplicate_of", null)
    .select("merchant").maybeSingle();
  if (!error && !data) {
    // A merge you made in Review: bring the spend back, still flagged.
    const m = await db.from("transactions").select("duplicate_of").eq("id", id).eq("user_id", uid)
      .eq("status", "rejected").not("duplicate_of", "is", null).not("reviewed_at", "is", null).maybeSingle();
    if (m.data) {
      ({ data, error } = await db.from("transactions")
        .update({ status: "pending", reviewed_at: null, duplicate_of: null, likely_duplicate_of: m.data.duplicate_of })
        .eq("id", id).eq("user_id", uid).select("merchant").maybeSingle());
    }
  }
  if (error || !data) back("/review", "Couldn't undo that one.");
  // The decision was reverted: don't let the learning loop learn from it.
  const last = await adminClient().from("decision_log").select("id").eq("user_id", uid).eq("transaction_id", id)
    .order("decided_at", { ascending: false }).limit(1).maybeSingle();
  if (last.data) await adminClient().from("decision_log").delete().eq("id", last.data.id).eq("user_id", uid);
  return data.merchant;
}

/** Settings → "Learn now": run the learning loop for the signed-in user. */
export async function learnNow() {
  const { uid } = await getContext();
  const r = await learnForUser(adminClient(), uid);
  revalidatePath("/settings");
  back("/settings", r.ok ? `${r.summary} (${r.added} new, ${r.updated} refined, ${r.retired} retired)` : r.summary, r.ok ? "ok" : "error");
}

/** Switch off a learned fact the user says is wrong. */
export async function retireFact(fd: FormData) {
  const { db, uid } = await getContext();
  await db.from("knowledge_facts").update({ active: false, updated_at: new Date().toISOString() }).eq("id", str(fd, "id")).eq("user_id", uid);
  revalidatePath("/settings");
  back("/settings", "Removed", "ok");
}

// ---------------------------------------------------------------------------
// Trips
// ---------------------------------------------------------------------------
const TripForm = z.object({
  id: optId,
  name: z.string().trim().min(1).max(80),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  kind: z.enum(["personal", "business"]).default("personal"),
  budget: z.string().optional(),
  links: z.string().max(2000).optional(),
  things_to_bring: z.string().max(4000).optional(),
  remarks: z.string().max(2000).optional(),
});

export async function saveTrip(fd: FormData) {
  const { db, uid } = await getContext();
  const back_ = str(fd, "return_to") || "/trips";
  const p = TripForm.safeParse(Object.fromEntries(fd));
  if (!p.success) back(back_, "Name and dates needed.");
  const f = p.data;
  if (f.end_date && f.end_date < f.start_date) back(back_, "The end date is before the start date.");
  const budget = f.budget ? Number(f.budget.replace(/,/g, "")) : null;
  const row = {
    name: f.name, kind: f.kind, start_date: f.start_date, end_date: f.end_date || null,
    budget: budget != null && Number.isFinite(budget) && budget >= 0 ? budget : null,
    ...(f.links !== undefined ? { links: f.links || null } : {}),
    ...(f.things_to_bring !== undefined ? { things_to_bring: f.things_to_bring || null } : {}),
    ...(f.remarks !== undefined ? { remarks: f.remarks || null } : {}),
  };
  const res = f.id
    ? await db.from("trips").update(row).eq("id", f.id).eq("user_id", uid).select("id").single()
    : await db.from("trips").insert({ ...row, user_id: uid }).select("id").single();
  if (res.error) {
    console.error("saveTrip", res.error);
    back(back_, res.error.code === "23505" ? "A trip with that name and start date already exists."
      : res.error.message.includes("work spends") ? "Has work spends, so it stays Business."
      : "Couldn't save the trip.");
  }
  revalidatePath("/", "layout");
  back(`/trips/${res.data.id}`, "Trip saved.", "ok");
}

export async function deleteTrip(fd: FormData) {
  const { db, uid } = await getContext();
  await db.from("trips").delete().eq("id", str(fd, "id")).eq("user_id", uid);
  revalidatePath("/", "layout");
  back("/trips", "Trip deleted", "ok");
}

/** Monthly Giving budget (allowance to family, gifts, donations). Empty clears it. */
export async function saveGivingBudget(fd: FormData) {
  const { db, uid } = await getContext();
  const raw = str(fd, "budget").replace(/,/g, "");
  const budget = raw ? Number(raw) : null;
  if (budget != null && (!Number.isFinite(budget) || budget < 0 || budget > 1e9)) back("/giving", "Budget must be a positive number.");
  const { error } = await db.from("profiles").update({ giving_monthly_budget: budget }).eq("id", uid);
  if (error) {
    console.error("saveGivingBudget", error);
    back("/giving", "Couldn't save the budget.");
  }
  revalidatePath("/", "layout");
  back("/giving", budget ? "Giving budget saved." : "Giving budget cleared.", "ok");
}

/** Ad hoc bucket: rename or set a yearly budget (empty clears it); id "" creates one. */
export async function saveBucket(fd: FormData) {
  const { db, uid } = await getContext();
  const id = str(fd, "id");
  const name = str(fd, "name").slice(0, 60);
  const raw = str(fd, "budget").replace(/,/g, "");
  const budget = raw ? Number(raw) : null;
  const backTo = `/adhoc?y=${str(fd, "y") || new Date().getFullYear()}`;
  if (!name) back(backTo, "Name needed.");
  if (budget != null && (!Number.isFinite(budget) || budget < 0)) back(backTo, "Budget must be a positive number.");
  const res = id
    ? await db.from("adhoc_buckets").update({ name, yearly_budget: budget }).eq("id", id).eq("user_id", uid)
    : await db.from("adhoc_buckets").insert({ user_id: uid, name, yearly_budget: budget, sort_order: 50 });
  if (res.error) {
    console.error("saveBucket", res.error);
    back(backTo, res.error.code === "23505" ? "That bucket already exists." : "Couldn't save the bucket.");
  }
  revalidatePath("/", "layout");
  back(backTo, "Saved", "ok");
}

const SOURCE = /^(none|personal|trip|household(:(allowance|bills|settle|project))?|giving(:(parents|regular|adhoc))?|adhoc(:[0-9a-f-]{36})?|personal:cat:[0-9a-f-]{36})$/i;

/** Save every plan line at once: edits, deletes, and one new line. */
export async function savePlan(fd: FormData) {
  const { db, uid } = await getContext();
  const count = Math.min(200, Number(str(fd, "count")) || 0);
  const updates: { id?: string; grp: string; name: string; amount: number; source: string; period: string; keywords: string | null; sort_order: number }[] = [];
  const deletes: string[] = [];
  for (let i = 0; i < count; i++) {
    const id = str(fd, `id.${i}`);
    if (id && !ID.test(id)) back("/plan/edit", "Couldn't save the plan.");
    if (id && fd.get(`delete.${i}`)) { deletes.push(id); continue; }
    const name = str(fd, `name.${i}`).slice(0, 60);
    const raw = str(fd, `amount.${i}`).replace(/[,$]/g, "");
    if (!id && !name) continue;
    if (!name) back("/plan/edit", "Name needed.");
    const amount = raw ? Number(raw) : 0;
    if (!Number.isFinite(amount) || amount < 0 || amount > 1e9) back("/plan/edit", `${name}: amount must be a positive number.`);
    const source = str(fd, `source.${i}`) || "none";
    if (!SOURCE.test(source)) back("/plan/edit", `${name}: unknown spends.`);
    const period = str(fd, `period.${i}`) === "year" ? "year" : "month";
    const keywords = str(fd, `keywords.${i}`).slice(0, 200) || null;
    updates.push({ ...(id ? { id } : {}), grp: str(fd, `grp.${i}`).slice(0, 40), name, amount: Math.round(amount * 100) / 100, source, period, keywords, sort_order: (i + 1) * 10 });
  }
  if (deletes.length) {
    const { error } = await db.from("plan_lines").delete().eq("user_id", uid).in("id", deletes);
    if (error) { console.error("savePlan delete", error); back("/plan/edit", "Couldn't save the plan."); }
  }
  for (const u of updates) {
    const { id, ...row } = u;
    const { error } = id
      ? await db.from("plan_lines").update(row).eq("id", id).eq("user_id", uid)
      : await db.from("plan_lines").insert({ ...row, user_id: uid });
    if (error) { console.error("savePlan", error); back("/plan/edit", "Couldn't save the plan."); }
  }
  revalidatePath("/", "layout");
  back("/plan", "Plan saved", "ok");
}
