import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { spendValue } from "../format";

/**
 * Paying a partner back for household spend she made: shown in Household, never counted as
 * spending (her spend is counted where it happened). See CLAUDE.md "Settle-up".
 */
export const isSettleUp = (r: { allocation: string; household_pot?: string | null }) => r.allocation === "household" && r.household_pot === "settle";

export interface SummaryRow {
  id: string;
  user_id: string;
  amount: number | string;
  fx_rate: number | string | null;
  base_amount: number | string | null;
  kind: string;
  allocation: string;
  category_id: string | null;
  household_pot?: string | null;
  household_id: string | null;
  reimbursed_at: string | null;
  shared_shares?: { amount: number | string; settled_at: string | null }[];
}

/** Your share of a row in base currency (shared: total minus what others owe you). */
export function myShare(r: SummaryRow): number {
  const total = spendValue(r.kind, r.base_amount == null ? null : Number(r.base_amount));
  if (r.allocation !== "shared" || !r.shared_shares?.length) return total;
  const rate = r.fx_rate == null ? 0 : Number(r.fx_rate);
  const others = r.shared_shares.reduce((s, x) => s + Number(x.amount), 0) * rate;
  return Math.max(0, total - others);
}

/** Personal spending for a period. Trips and Giving are their own allocations, so they're not in here. */
export async function personalMonth(db: SupabaseClient, uid: string, start: string, end: string) {
  const { data } = await db.from("transactions")
    .select("id, user_id, amount, fx_rate, base_amount, kind, allocation, category_id, household_id, reimbursed_at, shared_shares(amount, settled_at)")
    .eq("user_id", uid).eq("status", "confirmed").in("allocation", ["personal", "shared"]).is("trip_id", null)
    .gte("occurred_at", start).lt("occurred_at", end);
  const rows = (data ?? []) as SummaryRow[];
  const byCategory = new Map<string | null, number>();
  let total = 0;
  let investments = 0;
  for (const r of rows) {
    if (r.kind === "investment") investments += Number(r.base_amount ?? 0);
    const v = myShare(r);
    total += v;
    if (v !== 0) byCategory.set(r.category_id, (byCategory.get(r.category_id) ?? 0) + v);
  }
  return { total, investments, byCategory, count: rows.length };
}

export async function householdMonth(db: SupabaseClient, householdId: string, start: string, end: string) {
  const { data } = await db.from("transactions")
    .select("id, user_id, amount, fx_rate, base_amount, kind, allocation, category_id, household_id, reimbursed_at")
    .eq("household_id", householdId).eq("status", "confirmed").eq("allocation", "household")
    .or("household_pot.is.null,household_pot.eq.allowance")
    .gte("occurred_at", start).lt("occurred_at", end);
  const rows = (data ?? []) as SummaryRow[];
  return { spent: rows.reduce((s, r) => s + spendValue(r.kind, r.base_amount == null ? null : Number(r.base_amount)), 0), rows };
}

export interface BillLine { merchant: string; amount: number; usual: number | null; unusual: boolean; ids: string[] }

/**
 * Bills pot for a month, grouped by merchant, with each merchant's usual amount
 * (average of the previous 3 months) so unusually high bills can be flagged.
 */
export async function billsMonth(db: SupabaseClient, householdId: string, start: string, end: string, historyStart: string) {
  const { data } = await db.from("transactions")
    .select("id, merchant, merchant_key, base_amount, kind, occurred_at")
    .eq("household_id", householdId).eq("status", "confirmed").eq("allocation", "household").eq("household_pot", "bills")
    .gte("occurred_at", historyStart).lt("occurred_at", end);
  const rows = data ?? [];
  const thisMonth = rows.filter((r) => r.occurred_at >= start);
  const before = rows.filter((r) => r.occurred_at < start);
  const val = (r: { kind: string; base_amount: number | string | null }) => spendValue(r.kind, r.base_amount == null ? null : Number(r.base_amount));

  const lines = new Map<string, BillLine>();
  for (const r of thisMonth) {
    const key = r.merchant_key ?? r.merchant ?? "?";
    const l = lines.get(key) ?? { merchant: r.merchant ?? "—", amount: 0, usual: null, unusual: false, ids: [] as string[] };
    l.amount += val(r);
    l.ids.push(r.id);
    lines.set(key, l);
  }
  for (const [key, l] of lines) {
    const past = before.filter((r) => (r.merchant_key ?? r.merchant ?? "?") === key);
    if (past.length) {
      const months = new Set(past.map((r) => r.occurred_at.slice(0, 7))).size;
      l.usual = past.reduce((s2, r) => s2 + val(r), 0) / Math.max(1, months);
      l.unusual = l.usual > 0 && l.amount > l.usual * 1.3 && l.amount - l.usual > 10;
    }
  }
  const prevMonthStart = new Date(new Date(start).getTime() - 1).toISOString().slice(0, 7);
  const lastMonthTotal = before.filter((r) => toSgtMonth(r.occurred_at) === prevMonthStart).reduce((s2, r) => s2 + val(r), 0);
  const total = [...lines.values()].reduce((s2, l) => s2 + l.amount, 0);
  return { total, lastMonthTotal, lines: [...lines.values()].sort((a, b) => b.amount - a.amount) };
}

function toSgtMonth(iso: string): string {
  return new Date(new Date(iso).getTime() + 8 * 3600e3).toISOString().slice(0, 7);
}

export type GivingKindName = "parents" | "regular" | "adhoc";
export interface GivingRow { id: string; occurred_at: string; merchant: string | null; amount: number | string; currency: string; base_amount: number | string | null; kind: string; giving_kind: GivingKindName }

/** Giving in a period (allocation "giving"), with totals per branch. */
export async function givingPeriod(db: SupabaseClient, uid: string, start: string, end: string) {
  const { data } = await db.from("transactions")
    .select("id, occurred_at, merchant, amount, currency, base_amount, kind, giving_kind")
    .eq("user_id", uid).eq("status", "confirmed").eq("allocation", "giving")
    .gte("occurred_at", start).lt("occurred_at", end).order("occurred_at", { ascending: false });
  const rows = (data ?? []) as GivingRow[];
  const byKind: Record<GivingKindName, number> = { parents: 0, regular: 0, adhoc: 0 };
  let total = 0;
  for (const r of rows) {
    const v = spendValue(r.kind, r.base_amount == null ? null : Number(r.base_amount));
    total += v;
    byKind[r.giving_kind ?? "adhoc"] += v;
  }
  return { total, byKind, rows };
}

export interface MonthSplit {
  personal: number; household: number; giving: number; trip: number; adhoc: number;   // spending
  work: number; investment: number; cardPayments: number;              // not your spending
  total: number;                                                       // personal + household + giving (trips, ad hoc apart)
}

/**
 * One month split by allocation, so the Summary numbers add up. Monthly spending =
 * personal (your share) + household (everyone in the household) + giving.
 * Trips and ad hoc are irregular and tracked by year, so they're shown apart.
 * Work (claimable), investments and card payments are listed but not spending.
 */
const SPLIT_COLS = "id, user_id, occurred_at, amount, fx_rate, base_amount, kind, allocation, category_id, household_id, household_pot, reimbursed_at, shared_shares(amount, settled_at)";
const emptySplit = (): MonthSplit => ({ personal: 0, household: 0, giving: 0, trip: 0, adhoc: 0, work: 0, investment: 0, cardPayments: 0, total: 0 });

function addToSplit(s: MonthSplit, r: SummaryRow, uid: string) {
  const base = Number(r.base_amount ?? 0);
  if (r.kind === "card_payment") { if (r.user_id === uid) s.cardPayments += base; return; }
  if (isSettleUp(r)) return;
  if (r.allocation === "household") { s.household += spendValue(r.kind, base); return; }
  if (r.user_id !== uid) return;
  if (r.allocation === "investment") s.investment += r.kind === "refund" ? -base : r.kind === "investment" || r.kind === "spend" ? base : 0;
  else if (r.allocation === "work") s.work += spendValue(r.kind, base);
  else if (r.allocation === "giving") s.giving += spendValue(r.kind, base);
  else if (r.allocation === "trip") s.trip += spendValue(r.kind, base);
  else if (r.allocation === "adhoc") s.adhoc += spendValue(r.kind, base);
  else if (r.allocation === "personal" || r.allocation === "shared") s.personal += myShare(r);
}

/** Confirmed rows in a period, fetched in pages (the API caps a response at 1000 rows). */
async function splitRows(db: SupabaseClient, uid: string, householdId: string | null, start: string, end: string) {
  const scope = householdId ? `user_id.eq.${uid},household_id.eq.${householdId}` : `user_id.eq.${uid}`;
  const rows: (SummaryRow & { occurred_at: string })[] = [];
  for (let from = 0; from < 50_000; from += 1000) {
    const { data } = await db.from("transactions").select(SPLIT_COLS)
      .or(scope).eq("status", "confirmed").is("duplicate_of", null)
      .gte("occurred_at", start).lt("occurred_at", end).order("id").range(from, from + 999);
    rows.push(...((data ?? []) as unknown as (SummaryRow & { occurred_at: string })[]));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

export async function monthSplit(db: SupabaseClient, uid: string, householdId: string | null, start: string, end: string): Promise<MonthSplit> {
  const s = emptySplit();
  for (const r of await splitRows(db, uid, householdId, start, end)) addToSplit(s, r, uid);
  s.total = s.personal + s.household + s.giving;
  return s;
}

/** Singapore-time "YYYY-MM" of an ISO timestamp. */
const sgtYm = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3600e3).toISOString().slice(0, 7);
const ymStart = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1, -8)).toISOString();

/** Each month from `fromYm` to `toYm` (inclusive, Singapore time), split by allocation. */
export async function monthsSplit(db: SupabaseClient, uid: string, householdId: string | null, fromYm: string, toYm: string): Promise<Map<string, MonthSplit>> {
  const out = new Map<string, MonthSplit>();
  for (let ym = fromYm; ym <= toYm; ) {
    out.set(ym, emptySplit());
    const [y, m] = ym.split("-").map(Number) as [number, number];
    ym = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  }
  const [ty, tm] = toYm.split("-").map(Number) as [number, number];
  const end = new Date(Date.UTC(ty, tm, 1, -8)).toISOString();
  for (const r of await splitRows(db, uid, householdId, ymStart(fromYm), end)) {
    const s = out.get(sgtYm(r.occurred_at));
    if (s) addToSplit(s, r, uid);
  }
  for (const s of out.values()) s.total = s.personal + s.household + s.giving;
  return out;
}

/** The first month with any confirmed transaction (yours or the household's), or null. */
export async function firstMonth(db: SupabaseClient, uid: string, householdId: string | null): Promise<string | null> {
  const scope = householdId ? `user_id.eq.${uid},household_id.eq.${householdId}` : `user_id.eq.${uid}`;
  const { data } = await db.from("transactions").select("occurred_at").or(scope).eq("status", "confirmed")
    .is("duplicate_of", null).order("occurred_at", { ascending: true }).limit(1);
  const first = (data as { occurred_at: string }[] | null)?.[0]?.occurred_at;
  return first ? sgtYm(first) : null;
}

/** A year split by month (Singapore time): index 0 is January. */
export async function yearSplit(db: SupabaseClient, uid: string, householdId: string | null, year: number): Promise<MonthSplit[]> {
  const m = await monthsSplit(db, uid, householdId, `${year}-01`, `${year}-12`);
  return [...m.values()];
}
