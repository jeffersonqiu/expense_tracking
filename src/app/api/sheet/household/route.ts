import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { bearer, sha256 } from "@/lib/server/security";
import { monthRange } from "@/lib/server/context";
import { sheetRows, type SheetSource } from "@/lib/server/sheet";

export const runtime = "nodejs";

/**
 * Read-only, for the Google Sheet's "Update from tracker" menu (apps-script/Sheet.gs): the key
 * owner's confirmed Household spends in the allowance pot for one month (?m=YYYY-MM), in base
 * currency. Bills and Settle-up are left out. Needs a key of scope 'sheet'.
 */
export async function GET(req: Request) {
  const key = bearer(req);
  if (!key) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = adminClient();
  const k = await db.from("ingest_keys").select("id, user_id").eq("key_hash", sha256(key)).eq("scope", "sheet").is("revoked_at", null).maybeSingle();
  if (!k.data) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const m = new URL(req.url).searchParams.get("m") ?? "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return NextResponse.json({ error: "m must be YYYY-MM" }, { status: 400 });
  const userId = k.data.user_id as string;
  const { start, end } = monthRange(m);

  const [rows, pending, profile] = await Promise.all([
    db.from("transactions")
      .select("occurred_at, merchant, amount, currency, base_amount, kind, categories(name)")
      .eq("user_id", userId).eq("status", "confirmed").eq("allocation", "household").is("duplicate_of", null)
      .or("household_pot.is.null,household_pot.eq.allowance").in("kind", ["spend", "refund"])
      .gte("occurred_at", start).lt("occurred_at", end).order("occurred_at"),
    db.from("transactions").select("id", { count: "exact", head: true })
      .eq("user_id", userId).eq("status", "pending").is("duplicate_of", null).in("kind", ["spend", "refund"])
      .gte("occurred_at", start).lt("occurred_at", end),
    db.from("profiles").select("base_currency").eq("id", userId).maybeSingle(),
    db.from("ingest_keys").update({ last_used_at: new Date().toISOString() }).eq("id", k.data.id),
  ]);
  if (rows.error || pending.error) return NextResponse.json({ error: "read failed" }, { status: 500 });
  const out = sheetRows((rows.data ?? []) as unknown as SheetSource[]);
  return NextResponse.json({ month: m, currency: profile.data?.base_currency ?? "SGD", ...out, inReview: pending.count ?? 0 });
}
