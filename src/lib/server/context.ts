import "server-only";
import { redirect } from "next/navigation";
import { userClient } from "../supabase/server";

export interface Category { id: string; name: string }
export interface Household { id: string; name: string; owner_id: string; monthly_budget: number; currency: string }
export interface Trip {
  id: string; name: string; kind: "personal" | "business"; start_date: string; end_date: string | null; budget: number | null;
  links: string | null; things_to_bring: string | null; remarks: string | null;
  baseline_daily: number; baseline_transport: number; baseline_hotels: number; baseline_unsplit: number;
}
export interface Project { id: string; household_id: string; name: string; budget: number | null; status: string }

/** Everything most pages need about the signed-in user. Redirects to /login when signed out. */
export async function getContext() {
  const db = await userClient();
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) redirect("/login");
  const uid = auth.user.id;

  const [profile, categories, households, pending, projects, trips] = await Promise.all([
    db.from("profiles").select("id, email, display_name, base_currency, is_owner, giving_monthly_budget").eq("id", uid).single(),
    db.from("categories").select("id, name").eq("user_id", uid).order("sort_order"),
    db.from("households").select("id, name, owner_id, monthly_budget, currency"),
    db.from("transactions").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("status", "pending").is("duplicate_of", null),
    db.from("household_projects").select("id, household_id, name, budget, status").order("created_at"),
    db.from("trips").select("*").eq("user_id", uid).order("start_date", { ascending: false }).limit(200),
  ]);

  return {
    db,
    uid,
    profile: profile.data as { id: string; email: string; display_name: string | null; base_currency: string; is_owner: boolean; giving_monthly_budget: number | string | null } | null,
    categories: (categories.data ?? []) as Category[],
    households: ((households.data ?? []) as Household[]).map((h) => ({ ...h, monthly_budget: Number(h.monthly_budget) })),
    pendingCount: pending.count ?? 0,
    trips: ((trips.data ?? []) as Trip[]).map((t) => ({
      ...t, budget: t.budget == null ? null : Number(t.budget),
      baseline_daily: Number(t.baseline_daily), baseline_transport: Number(t.baseline_transport),
      baseline_hotels: Number(t.baseline_hotels), baseline_unsplit: Number(t.baseline_unsplit),
    })),
    projects: ((projects.data ?? []) as Project[]).map((p) => ({ ...p, budget: p.budget == null ? null : Number(p.budget) })),
  };
}

/** [start, end) of a month in Singapore time, as ISO strings. `ym` = "2026-11". */
export function monthRange(ym?: string): { ym: string; start: string; end: string } {
  const now = new Date(Date.now() + 8 * 3600e3);
  const [y, m] = (ym && /^\d{4}-\d{2}$/.test(ym) ? ym : now.toISOString().slice(0, 7)).split("-").map(Number) as [number, number];
  const start = new Date(Date.UTC(y, m - 1, 1, -8)).toISOString();
  const end = new Date(Date.UTC(y, m, 1, -8)).toISOString();
  return { ym: `${y}-${String(m).padStart(2, "0")}`, start, end };
}

export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** Which household pot a category usually belongs to. */
export function defaultPot(categoryName: string | null | undefined, hasOpenProject: boolean): "allowance" | "bills" | "project" {
  if (categoryName === "Bills" || categoryName === "Subscription") return "bills";
  if (categoryName === "House" && hasOpenProject) return "project";
  return "allowance";
}

/** Start of the year (Singapore time) for a "YYYY-MM" month, as ISO. */
export function yearStart(ym: string): string {
  return new Date(Date.UTC(Number(ym.slice(0, 4)), 0, 1, -8)).toISOString();
}

/** Your most-used category ids (last 120 days), most used first: quick-pick fallback. */
export async function frequentCategories(db: Awaited<ReturnType<typeof getContext>>["db"], uid: string): Promise<string[]> {
  const { data } = await db.from("transactions").select("category_id")
    .eq("user_id", uid).eq("status", "confirmed").not("category_id", "is", null)
    .gte("occurred_at", new Date(Date.now() - 120 * 86400e3).toISOString()).limit(1000);
  const counts = new Map<string, number>();
  for (const r of data ?? []) counts.set(r.category_id as string, (counts.get(r.category_id as string) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}
