import { NextResponse } from "next/server";
import { userClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Cheap check for the Review screen: how many spends are waiting, and the newest one. */
export async function GET() {
  const db = await userClient();
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "signed out" }, { status: 401 });
  const { data, count } = await db.from("transactions").select("id, created_at", { count: "exact" })
    .eq("user_id", auth.user.id).eq("status", "pending").is("duplicate_of", null)
    .order("created_at", { ascending: false }).limit(1);
  return NextResponse.json({ count: count ?? 0, newest: data?.[0]?.id ?? null }, { headers: { "Cache-Control": "no-store" } });
}
