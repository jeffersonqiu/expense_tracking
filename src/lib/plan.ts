// Spending plan: match captured spends to plan lines. Pure functions, so they're testable.

export interface PlanLine {
  id: string;
  grp: string;
  name: string;
  amount: number;          // per month
  source: string;          // see SOURCES below
  period: "month" | "year";
  keywords: string | null; // comma separated, matched against the merchant
  sort_order: number;
}

/**
 * Sources:
 *   personal            personal spends not taken by a more specific line
 *   personal:cat:<id>   personal spends in a category
 *   household           any household spend; household:allowance | :bills
 *   giving              any giving; giving:parents | :regular | :adhoc
 *   trip                trip spends
 *   adhoc               any ad hoc; adhoc:<bucketId>
 *   none                not captured (keywords only)
 */
export interface PlanTxn {
  id?: string;
  occurred_at: string;
  merchant: string | null;
  value: number;            // your share, base currency, refunds negative
  allocation: string;
  category_id: string | null;
  household_pot: string | null;
  giving_kind: string | null;
  adhoc_bucket_id: string | null;
}

export const SPENDING = new Set(["personal", "shared", "household", "giving", "trip", "adhoc"]);
/** Monthly spending (trips and ad hoc are yearly). Matches the Summary's monthly total. */
export const MONTHLY = new Set(["personal", "shared", "household", "giving"]);

export function keywordList(k: string | null): string[] {
  return (k ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/** Specific sources of a spend, most specific first. */
export function sourcesOf(t: PlanTxn): string[] {
  switch (t.allocation) {
    case "personal":
    case "shared":
      return t.category_id ? [`personal:cat:${t.category_id}`, "personal"] : ["personal"];
    case "household":
      return [`household:${t.household_pot ?? "allowance"}`, "household"];
    case "giving":
      return [`giving:${t.giving_kind ?? "adhoc"}`, "giving"];
    case "trip":
      return ["trip"];
    case "adhoc":
      return t.adhoc_bucket_id ? [`adhoc:${t.adhoc_bucket_id}`, "adhoc"] : ["adhoc"];
    default:
      return [];
  }
}

/** The line a spend counts toward: a keyword match wins, then the most specific source. */
export function lineFor(t: PlanTxn, lines: PlanLine[]): PlanLine | null {
  // Settle-up pays a partner back for household spend counted where she made it.
  if (t.allocation === "household" && t.household_pot === "settle") return null;
  const m = (t.merchant ?? "").toLowerCase();
  if (m && t.allocation !== "work" && t.allocation !== "investment") {
    // A monthly line only takes monthly spending, so a trip or ad hoc spend never lands in it.
    const byKw = lines.find((l) => (l.period === "year" || MONTHLY.has(t.allocation)) && keywordList(l.keywords).some((k) => m.includes(k)));
    if (byKw) return byKw;
  }
  if (!SPENDING.has(t.allocation)) return null;
  for (const s of sourcesOf(t)) {
    const l = lines.find((x) => x.source === s && !keywordList(x.keywords).length);
    if (l) return l;
  }
  return null;
}

export interface PlanRow {
  key: string;
  grp: string;
  name: string;
  period: "month" | "year";
  budget: number;      // this month, or the whole year for "year" rows
  actual: number;      // this month, or year to date
  lineIds: string[];
  txns: PlanTxn[];     // what counted, newest first
}

/**
 * Plan vs actual. `txns` run from the start of the year to the end of `monthStart`'s
 * month; monthly rows only count the month. Lines sharing a source (and no keywords)
 * are shown as one row, since their spends can't be told apart.
 */
export function planRows(lines: PlanLine[], txns: PlanTxn[], monthStart: string) {
  const sorted = [...lines].sort((a, b) => a.sort_order - b.sort_order);
  const rowKey = (l: PlanLine) => (keywordList(l.keywords).length || l.source === "none" ? `line:${l.id}` : `src:${l.source}:${l.period}`);
  const rows = new Map<string, PlanRow>();
  for (const l of sorted) {
    const k = rowKey(l);
    const r = rows.get(k);
    const budget = l.amount * (l.period === "year" ? 12 : 1);
    if (r) { r.name += ` + ${l.name}`; r.budget += budget; r.lineIds.push(l.id); }
    else rows.set(k, { key: k, grp: l.grp, name: l.name, period: l.period, budget, actual: 0, lineIds: [l.id], txns: [] });
  }
  let unplanned = 0;
  let unplannedMonth = 0;
  let monthSpent = 0;      // monthly spending this month: the Summary's "Monthly"
  let monthBudgeted = 0;   // the part of it that landed in a monthly row
  for (const t of txns) {
    const inMonth = t.occurred_at >= monthStart;
    if (inMonth && MONTHLY.has(t.allocation)) monthSpent += t.value;
    const l = lineFor(t, sorted);
    if (!l) {
      if (SPENDING.has(t.allocation) && inMonth) unplannedMonth += t.value;
      if (SPENDING.has(t.allocation)) unplanned += t.value;
      continue;
    }
    const r = rows.get(rowKey(l))!;
    if (r.period === "year" || inMonth) { r.actual += t.value; r.txns.push(t); }
    if (r.period === "month" && inMonth && MONTHLY.has(t.allocation)) monthBudgeted += t.value;
  }
  const list = [...rows.values()];
  for (const r of list) r.txns.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  const monthRows = list.filter((r) => r.period === "month");
  return {
    rows: list,
    unplanned: unplannedMonth,
    unplannedYear: unplanned,
    monthBudget: monthRows.reduce((s, r) => s + r.budget, 0),
    yearlyMonthly: sorted.filter((l) => l.period === "year").reduce((s, l) => s + l.amount, 0),
    monthActual: monthRows.reduce((s, r) => s + r.actual, 0),
    monthSpent,
    unbudgeted: monthSpent - monthBudgeted,  // monthly spending no monthly line covers
  };
}

/** Starting lines for a new plan; amounts are filled in by the user. */
export const TEMPLATE: { grp: string; name: string; source: string; period?: "year"; keywords?: string; category?: string[] }[] = [
  { grp: "Housing", name: "Utilities", source: "household:bills" },
  { grp: "Personal", name: "Personal allowance", source: "personal" },
  { grp: "Personal", name: "Gym", source: "cat", category: ["Gym", "Fitness", "Health"] },
  { grp: "Personal", name: "Transport", source: "cat", category: ["Transport"] },
  { grp: "Personal", name: "Phone", source: "cat", category: ["Phone", "Telco", "Bills"] },
  { grp: "Personal", name: "Subscriptions", source: "cat", category: ["Subscription", "Subscriptions"] },
  { grp: "Family", name: "Parents", source: "giving:parents" },
  { grp: "Family", name: "Holiday", source: "trip", period: "year" },
  { grp: "Misc. and Donation", name: "Miscellaneous", source: "adhoc", period: "year" },
  { grp: "Misc. and Donation", name: "Donation", source: "giving:regular" },
  { grp: "Insurance", name: "AXA", source: "none", keywords: "axa" },
  { grp: "Insurance", name: "Singlife", source: "none", keywords: "singlife" },
  { grp: "Insurance", name: "NTUC Income", source: "none", keywords: "ntuc income, income insurance" },
];

/** Choices for a line's source, for the editor. */
export function sourceOptions(categories: { id: string; name: string }[], buckets: { id: string; name: string }[]): { value: string; label: string }[] {
  return [
    { value: "personal", label: "Personal · rest" },
    ...categories.map((c) => ({ value: `personal:cat:${c.id}`, label: `Personal · ${c.name}` })),
    { value: "household", label: "Household · all" },
    { value: "household:allowance", label: "Household · Allowance" },
    { value: "household:bills", label: "Household · Bills" },
    { value: "giving", label: "Giving · all" },
    { value: "giving:parents", label: "Giving · Parents" },
    { value: "giving:regular", label: "Giving · Regular" },
    { value: "giving:adhoc", label: "Giving · Ad hoc" },
    { value: "trip", label: "Trips" },
    { value: "adhoc", label: "Ad hoc · all" },
    ...buckets.map((b) => ({ value: `adhoc:${b.id}`, label: `Ad hoc · ${b.name}` })),
    { value: "none", label: "Not captured" },
  ];
}

export interface PlanGroup { name: string; budget: number; actual: number; rows: PlanRow[] }

/**
 * Top-level view: monthly rows grouped in plan order, and yearly rows on their own
 * (a year's budget can't be added to a month's).
 */
export function planGroups(rows: PlanRow[]): { groups: PlanGroup[]; yearly: PlanRow[] } {
  const groups = new Map<string, PlanGroup>();
  for (const r of rows) {
    if (r.period !== "month") continue;
    const g = groups.get(r.grp) ?? { name: r.grp || "Other", budget: 0, actual: 0, rows: [] };
    g.budget += r.budget; g.actual += r.actual; g.rows.push(r);
    groups.set(r.grp, g);
  }
  return { groups: [...groups.values()], yearly: rows.filter((r) => r.period === "year") };
}
