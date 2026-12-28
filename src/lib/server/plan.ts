import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { spendValue } from "../format";
import { planRows, TEMPLATE, type PlanLine, type PlanTxn } from "../plan";
import { isSettleUp, myShare, type SummaryRow } from "./summary";
import { yearStart } from "./context";
import type { Category } from "./context";

/** The user's plan lines; a new user gets the template (amounts 0). */
export async function getPlanLines(db: SupabaseClient, uid: string, categories: Category[]): Promise<PlanLine[]> {
  const { data, error } = await db.from("plan_lines").select("id, grp, name, amount, source, period, keywords, sort_order")
    .eq("user_id", uid).order("sort_order").order("created_at");
  if (error) return [];
  if (data.length) return data.map((l) => ({ ...l, amount: Number(l.amount) })) as PlanLine[];
  const byName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
  const rows = TEMPLATE.flatMap((t, i) => {
    let source = t.source;
    if (source === "cat") {
      const id = t.category?.map((n) => byName.get(n.toLowerCase())).find(Boolean);
      if (!id) return [];
      source = `personal:cat:${id}`;
    }
    return [{ user_id: uid, grp: t.grp, name: t.name, amount: 0, source, period: t.period ?? "month", keywords: t.keywords ?? null, sort_order: (i + 1) * 10 }];
  });
  const made = await db.from("plan_lines").insert(rows).select("id, grp, name, amount, source, period, keywords, sort_order");
  return ((made.data ?? []) as PlanLine[]).map((l) => ({ ...l, amount: Number(l.amount) })).sort((a, b) => a.sort_order - b.sort_order);
}

/** Plan vs actual for a month ("YYYY-MM"); yearly lines are year to date. */
export async function planMonth(db: SupabaseClient, uid: string, householdId: string | null, lines: PlanLine[], ym: string, monthStart: string, monthEnd: string) {
  const scope = householdId ? `user_id.eq.${uid},household_id.eq.${householdId}` : `user_id.eq.${uid}`;
  // Read in pages: the API caps a response at 1000 rows, and a year runs past that.
  const data: unknown[] = [];
  for (let from = 0; from < 50_000; from += 1000) {
    const page = await db.from("transactions")
      .select("id, user_id, occurred_at, merchant, amount, fx_rate, base_amount, kind, allocation, category_id, household_id, household_pot, giving_kind, adhoc_bucket_id, reimbursed_at, shared_shares(amount, settled_at)")
      .or(scope).eq("status", "confirmed").is("duplicate_of", null).neq("kind", "card_payment")
      .gte("occurred_at", yearStart(ym)).lt("occurred_at", monthEnd).order("id").range(from, from + 999);
    data.push(...(page.data ?? []));
    if (!page.data || page.data.length < 1000) break;
  }
  const txns: PlanTxn[] = [];
  for (const r of data as (SummaryRow & { occurred_at: string; merchant: string | null; household_pot: string | null; giving_kind: string | null; adhoc_bucket_id: string | null })[]) {
    // Household spends count whoever paid; everything else only your own.
    if (r.allocation !== "household" && r.user_id !== uid) continue;
    if (isSettleUp(r)) continue;
    const value = r.allocation === "personal" || r.allocation === "shared" ? myShare(r) : spendValue(r.kind, r.base_amount == null ? null : Number(r.base_amount));
    if (!value) continue;
    txns.push({ id: r.id, occurred_at: r.occurred_at, merchant: r.merchant, value, allocation: r.allocation, category_id: r.category_id, household_pot: r.household_pot, giving_kind: r.giving_kind, adhoc_bucket_id: r.adhoc_bucket_id });
  }
  return planRows(lines, txns, monthStart);
}
