import { saveTransaction } from "./actions";
import { DateRange } from "./ui/DateRange";
import { NewTripButton } from "./ui/NewTripButton";
import { CategoryPicker } from "./ui/CategoryPicker";
import { AllocationPicker } from "./ui/AllocationPicker";
import { isHouseholdUtility } from "@/lib/pipeline/categorize";
import { money, sgtDateTime, toLocalInput } from "@/lib/format";
import { tripDates } from "@/lib/server/trips";
import type { AdhocBucket } from "@/lib/server/context";
import { defaultPot, type Category, type Household, type Project, type Trip } from "@/lib/server/context";

export interface TxnRow {
  id: string;
  occurred_at: string;
  amount: number | string;
  currency: string;
  base_amount?: number | string | null;
  base_currency?: string;
  kind: string;
  merchant: string | null;
  merchant_raw: string | null;
  category_id: string | null;
  allocation: string;
  claim_status: string | null;
  household_id: string | null;
  household_pot?: string | null;
  giving_kind?: string | null;
  adhoc_bucket_id?: string | null;
  trip_id?: string | null;
  trip_bucket?: string | null;
  suggestion?: unknown;
  project_id?: string | null;
  description: string | null;
  payment_method: string | null;
  needs_manual_amount: boolean;
  confidence: number | string | null;
  classifier: string | null;
  counterparty_type: string | null;
  status: string;
  source_emails?: { subject: string; from_address: string; body_text: string } | null;
  shared_shares?: { person_name: string; amount: number | string; settled_at: string | null }[];
}

const ALLOCATIONS = [
  { value: "personal", label: "Personal" },
  { value: "work", label: "Work" },
  { value: "trip", label: "Trip" },
  { value: "household", label: "Household" },
  { value: "giving", label: "Giving" },
  { value: "investment", label: "Investment" },
  { value: "adhoc", label: "Ad hoc" },
];

const sgtDay = (iso?: string) => new Date(new Date(iso ?? Date.now()).getTime() + 8 * 3600e3).toISOString().slice(0, 10);

/** Trips covering the spend's date first, then the closest by date (bookings happen before a trip). */
function tripOptions(trips: Trip[], occurredAt?: string, selected?: string | null): Trip[] {
  const d = sgtDay(occurredAt);
  const t = new Date(d).getTime();
  const gap = (x: Trip) => {
    const s = new Date(x.start_date).getTime(), e = new Date(x.end_date ?? x.start_date).getTime();
    return t < s ? s - t : t > e ? t - e : 0;
  };
  const near = [...trips].sort((a, b) => gap(a) - gap(b) || a.start_date.localeCompare(b.start_date)).slice(0, 12);
  const sel = selected ? trips.find((x) => x.id === selected) : undefined;
  return sel && !near.includes(sel) ? [sel, ...near] : near;
}

function suggestionSource(classifier: string | null, confidence: number | null): string {
  if (classifier === "memory") return "From your past choice";
  if (confidence != null && confidence < 50 && (classifier === "jev" || classifier === "haiku")) return `Not sure · ${confidence}%`;
  if (classifier === "rules") return "Suggested by keyword";
  if (classifier === "jev" || classifier === "haiku") {
    return `Suggested by ${classifier === "jev" ? "Jev" : "AI"}${confidence != null ? ` · ${confidence}%` : ""}`;
  }
  return "Suggested";
}

/** Shown on the card when a spend isn't a plain purchase (Investment is an allocation tile instead). */
const KIND_LABEL: Record<string, string> = { refund: "Refund", transfer: "Transfer", card_payment: "Card payment", income: "Income", hold: "Deposit hold" };

/** Apple system colours per category, for the round icon (Wallet-style). */
const CAT_COLORS: Record<string, string> = {
  Food: "#FF9500", Groceries: "#34C759", Transport: "#007AFF", Shopping: "#FF2D55", Bills: "#5AC8FA",
  Subscription: "#5856D6", Health: "#FF3B30", House: "#A2845E", Travel: "#32ADE6", Hotels: "#AF52DE",
  Clothes: "#FF6482", Entertainment: "#BF5AF2", Invest: "#30B0C7", Work: "#8E8E93", Giving: "#FF375F", Other: "#8E8E93",
};
const monoColor = (cat?: string | null) => (cat && CAT_COLORS[cat]) || "#8E8E93";

/** One captured spend: review card, edit form, or manual entry. */
export function TxnForm({
  txn, categories, households, projects = [], trips = [], frequent = [], buckets = [], returnTo, mode,
}: {
  buckets?: AdhocBucket[];
  /** Your most-used category ids, most used first (fallback for quick picks). */
  frequent?: string[];
  txn: TxnRow | null;
  categories: Category[];
  households: Household[];
  projects?: Project[];
  trips?: Trip[];
  returnTo: string;
  mode: "review" | "edit" | "new";
}) {
  const personHint = txn?.counterparty_type === "individual";
  const amountSigned = txn ? (txn.kind === "refund" ? -Number(txn.amount) : Number(txn.amount)) : 0;
  const showConv = txn && txn.base_currency && txn.currency !== txn.base_currency;
  const confidence = txn?.confidence != null ? Math.round(Number(txn.confidence) * 100) : null;
  const openProjects = projects.filter((p) => p.status === "open");
  const catName = categories.find((c) => c.id === txn?.category_id)?.name;
  // A utility that arrived as Personal (nothing remembered yet) is suggested as a household bill.
  const utilityHint = !!txn && txn.status === "pending" && txn.allocation === "personal" && !txn.suggestion
    && households.length > 0 && isHouseholdUtility(txn.merchant_raw ?? txn.merchant ?? "");
  // "Shared" is retired: old shared spends show as Personal (their shares are kept in Balances).
  const allocation = utilityHint ? "household" : txn?.allocation === "shared" ? "personal" : txn?.allocation ?? "personal";
  const pot = utilityHint ? "bills" : txn?.household_pot ?? defaultPot(catName, openProjects.length > 0);

  const suggested = mode === "review" && !!txn?.category_id && txn.classifier !== "manual";
  // Quick picks: the current/AI choice, then Jev's ranking, then your most-used categories.
  const pickable = categories.filter((c) => c.name !== "Giving" && c.name !== "Invest");
  const idByName = new Map(pickable.map((c) => [c.name, c.id]));
  const ranks = ((txn?.suggestion as { ranks?: string[] } | null)?.ranks ?? []).map((n) => idByName.get(n)).filter((x): x is string => !!x);
  const quick = [...new Set([txn?.category_id ?? "", ...ranks, ...frequent])]
    .filter((id) => id && pickable.some((c) => c.id === id)).slice(0, 4);
  const sel = (name: string, value: string, options: { value: string; label: string }[], extra?: React.ReactNode) => (
    <select name={name} defaultValue={value}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      {extra}
    </select>
  );

  return (
    <form action={saveTransaction} className="review">
      <input type="hidden" name="id" value={txn?.id ?? ""} />
      <input type="hidden" name="return_to" value={returnTo} />

      {txn && (
        <header className="tx-hero">
          <div className="tx-mono" aria-hidden="true" style={{ background: monoColor(txn.allocation === "giving" ? "Giving" : catName) }}>{(txn.merchant ?? txn.merchant_raw ?? "?").trim().charAt(0).toUpperCase()}</div>
          <div className="tx-merchant">{txn.merchant ?? txn.merchant_raw ?? "Unknown merchant"}</div>
          <div className={`tx-amount${amountSigned < 0 ? " good" : ""}`}>{money(amountSigned, txn.currency)}</div>
          <div className="tx-meta">
            {[
              showConv ? money(txn.base_amount ?? null, txn.base_currency) : null,
              sgtDateTime(txn.occurred_at),
              txn.payment_method,
              txn.description?.startsWith("Received ") ? txn.description.split(" · ")[0] : null,
              personHint ? "to a person" : null,
            ].filter(Boolean).join(" · ")}
          </div>
          {(KIND_LABEL[txn.kind] || txn.needs_manual_amount) && (
            <div className="tx-pills">
              {KIND_LABEL[txn.kind] && <span className={`pill ${txn.kind === "refund" ? "good" : ""}`}>{KIND_LABEL[txn.kind]}</span>}
              {txn.needs_manual_amount && <span className="pill warn">Check amount</span>}
            </div>
          )}
        </header>
      )}

      <div className="igroup">
        <div className="irow irow-stack irow-alloc"><span className="irow-label opt-label">Allocation</span>
          <AllocationPicker value={allocation === "shared" ? "personal" : allocation}
            suggested={mode === "review" && txn?.classifier !== "manual" ? (allocation === "shared" ? "personal" : allocation) : null} />
        </div>

        <div className="when-work">
          <label className="irow"><span className="irow-label">Claim</span>
            <span className="irow-value">{sel("claim_status", txn?.claim_status ?? "to_claim", [
              { value: "to_claim", label: "To claim" }, { value: "submitted", label: "Submitted" }, { value: "reimbursed", label: "Reimbursed" },
            ])}</span></label>
        </div>

        <div className="when-giving">
          <label className="irow"><span className="irow-label">Giving</span>
            <span className="irow-value">{sel("giving_kind", txn?.giving_kind ?? "adhoc", [
              { value: "parents", label: "Parents" }, { value: "regular", label: "Regular" }, { value: "adhoc", label: "Ad hoc" },
            ])}</span></label>
        </div>

        <div className="when-adhoc">
          <label className="irow"><span className="irow-label">Bucket</span>
            <span className="irow-value">{sel("adhoc_bucket_id",
              txn?.adhoc_bucket_id ?? (catName === "House" ? buckets.find((b) => /home|reno/i.test(b.name))?.id : undefined) ?? buckets[0]?.id ?? "__new",
              buckets.map((b) => ({ value: b.id, label: b.name })), <option value="__new">New bucket…</option>)}</span></label>
          <label className="irow when-newbucket"><span className="irow-label">Name</span>
            <span className="irow-value"><input name="new_bucket_name" placeholder="Car" maxLength={60} aria-label="New bucket name" /></span></label>
        </div>

        <div className="when-household">
          {households.length > 1 && (
            <label className="irow"><span className="irow-label">Household</span>
              <span className="irow-value">{sel("household_id", txn?.household_id ?? households[0]?.id ?? "", households.map((h) => ({ value: h.id, label: h.name })))}</span></label>
          )}
          {households.length === 1 && <input type="hidden" name="household_id" value={households[0]!.id} />}
          {households.length === 0 && <div className="irow"><span className="irow-label bad">No household yet</span></div>}
          <label className="irow"><span className="irow-label">Pot</span>
            <span className="irow-value">{sel("household_pot", pot, [
              { value: "allowance", label: "Allowance" }, { value: "bills", label: "Bills" }, { value: "project", label: "Project" },
            ])}</span></label>
          <div className="when-project">
            <label className="irow"><span className="irow-label">Project</span>
              <span className="irow-value">{sel("project_id", txn?.project_id ?? openProjects[0]?.id ?? "__new",
                openProjects.map((p) => ({ value: p.id, label: p.name })), <option value="__new">New project…</option>)}</span></label>
            <label className="irow when-newproject"><span className="irow-label">Name</span>
              <span className="irow-value"><input name="new_project_name" placeholder="Renovation 2026" maxLength={80} aria-label="New project name" /></span></label>
          </div>
        </div>

        <div className="when-trip-alloc">
          <label className="irow"><span className="irow-label">Trip</span>
            <span className="irow-value">
              <select name="trip_id" defaultValue={txn?.trip_id ?? ""}>
                <option value="">{trips.length ? "Choose" : "None"}</option>
                {tripOptions(trips, txn?.occurred_at, txn?.trip_id).map((t) => (
                  <option key={t.id} value={t.id}>{t.name} · {tripDates(t)}{t.kind === "business" ? " · Business" : ""}</option>
                ))}
                <option value="__new">New trip…</option>
              </select>
            </span></label>
          <div className="when-newtrip">
            <label className="irow"><span className="irow-label">Name</span>
              <span className="irow-value"><input name="new_trip_name" placeholder="Italy" maxLength={80} aria-label="New trip name" /></span></label>
            <label className="irow when-trip-only"><span className="irow-label">Type</span>
              <span className="irow-value">{sel("new_trip_kind", "personal", [{ value: "personal", label: "Personal" }, { value: "business", label: "Business" }])}</span></label>
            <div className="irow-block"><DateRange startName="new_trip_start" endName="new_trip_end" near={sgtDay(txn?.occurred_at)} /></div>
            <NewTripButton />
          </div>
          <div className="when-trip">
            <label className="irow"><span className="irow-label">Spent on</span>
              <span className="irow-value">{sel("trip_bucket", txn?.trip_bucket ?? "daily", [
                { value: "daily", label: "Daily" }, { value: "transport", label: "Transport" }, { value: "hotels", label: "Hotels" },
              ])}</span></label>
          </div>
        </div>

        <div className="when-not-giving">
          <div className="irow irow-cat"><span className="irow-label opt-label">Category</span>
            <CategoryPicker name="category_id" categories={pickable} quick={quick} value={txn?.category_id ?? ""}
              suggested={suggested ? txn!.category_id : null} />
          </div>
        </div>
      </div>

      <details className="igroup-more" open={mode !== "review" || !!txn?.needs_manual_amount}>
        <summary>{mode === "new" ? "Details" : "Details"}</summary>
        <div className="igroup">
          <label className="irow"><span className="irow-label">Merchant</span>
            <span className="irow-value"><input name="merchant" defaultValue={txn?.merchant ?? ""} required /></span></label>
          <label className="irow"><span className="irow-label">Amount</span>
            <span className="irow-value"><input name="amount" type="number" inputMode="decimal" step="0.01" min="0" defaultValue={txn ? Number(txn.amount) : ""} required /></span></label>
          <label className="irow"><span className="irow-label">Currency</span>
            <span className="irow-value"><input name="currency" defaultValue={txn?.currency ?? "SGD"} pattern="[A-Z]{3}" maxLength={3} required /></span></label>
          <label className="irow"><span className="irow-label">Date</span>
            <span className="irow-value"><input name="occurred_at" type="datetime-local" defaultValue={toLocalInput(txn?.occurred_at ?? new Date().toISOString())} required /></span></label>
          <label className="irow"><span className="irow-label">Type</span>
            <span className="irow-value">{sel("kind", txn?.kind === "investment" ? "spend" : txn?.kind ?? "spend", [
              { value: "spend", label: "Spend" }, { value: "refund", label: "Refund" },
              { value: "transfer", label: "Transfer" }, { value: "card_payment", label: "Card payment" }, { value: "hold", label: "Deposit hold" },
              { value: "income", label: "Income" },
            ])}</span></label>
          <label className="irow"><span className="irow-label">Note</span>
            <span className="irow-value"><input name="description" defaultValue={txn?.description ?? ""} maxLength={500} placeholder="Optional" /></span></label>
        </div>
        {txn?.source_emails && (
          <details className="igroup-email">
            <summary>Original email</summary>
            <div className="small muted">{txn.source_emails.from_address} · {txn.source_emails.subject}</div>
            <pre className="email">{txn.source_emails.body_text.slice(0, 3000)}</pre>
          </details>
        )}
      </details>

      <div className="actions">
        {mode === "review" ? (
          <>
            <div className="go">
              <button className="btn destructive" name="decision" value="reject" formNoValidate>Reject</button>
              <button type="button" className="btn plain skip-btn" data-skip aria-label="Skip">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 5l7 7-7 7" /><path d="M13 5l7 7-7 7" /></svg>
                <span>Skip</span>
              </button>
              <button className="btn primary" name="decision" value="accept">Accept</button>
            </div>
          </>
        ) : mode === "new" ? (
          <div className="go"><button className="btn primary" name="decision" value="accept">Add expense</button></div>
        ) : txn?.status === "rejected" ? (
          <div className="go">
            <button className="btn" name="decision" value="restore" formNoValidate>Back to Review</button>
            <button className="btn primary" name="decision" value="accept">Include</button>
          </div>
        ) : txn?.status === "pending" ? (
          <div className="go">
            <button className="btn destructive" name="decision" value="reject" formNoValidate>Reject</button>
            <button className="btn primary" name="decision" value="accept">Accept</button>
          </div>
        ) : (
          <div className="go">
            <button className="btn destructive" name="decision" value="reject" formNoValidate>Remove</button>
            <button className="btn primary" name="decision" value="save">Save changes</button>
          </div>
        )}
      </div>
    </form>
  );
}
