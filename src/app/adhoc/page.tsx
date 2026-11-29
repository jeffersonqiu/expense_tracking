import Link from "next/link";
import { getContext } from "@/lib/server/context";
import { money, sgtDate, spendValue } from "@/lib/format";
import { Shell, Header } from "../ui/Shell";
import { IconChevronRight, IconPlus } from "../ui/Icons";
import { Flash } from "../Flash";
import { saveBucket } from "../actions";

export const metadata = { title: "Ad hoc · Expenses" };

export default async function AdhocPage({ searchParams }: { searchParams: Promise<{ y?: string; error?: string; ok?: string }> }) {
  const sp = await searchParams;
  const { db, uid, profile, adhocBuckets, pendingCount } = await getContext();
  const base = profile?.base_currency ?? "SGD";
  const thisYear = String(new Date(Date.now() + 8 * 3600e3).getUTCFullYear());
  const year = sp.y && /^\d{4}$/.test(sp.y) ? sp.y : thisYear;
  const start = new Date(Date.UTC(Number(year), 0, 1, -8)).toISOString();
  const end = new Date(Date.UTC(Number(year) + 1, 0, 1, -8)).toISOString();
  const { data } = await db.from("transactions")
    .select("id, occurred_at, merchant, amount, currency, base_amount, kind, adhoc_bucket_id")
    .eq("user_id", uid).eq("status", "confirmed").eq("allocation", "adhoc").is("duplicate_of", null)
    .gte("occurred_at", start).lt("occurred_at", end).order("occurred_at", { ascending: false });
  const rows = data ?? [];
  const byBucket = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = r.adhoc_bucket_id ?? "none";
    byBucket.set(k, [...(byBucket.get(k) ?? []), r]);
  }
  const sum = (list: typeof rows) => list.reduce((s, r) => s + spendValue(r.kind, r.base_amount == null ? null : Number(r.base_amount)), 0);
  const total = sum(rows);
  const budget = adhocBuckets.reduce((s, b) => s + (b.yearly_budget ?? 0), 0);
  const buckets = [...adhocBuckets, ...(byBucket.has("none") ? [{ id: "none", name: "No bucket", yearly_budget: null, sort_order: 99 }] : [])];
  const years = [...new Set([thisYear, String(Number(thisYear) - 1), year])].sort().reverse();

  return (
    <Shell active="adhoc" pending={pendingCount}>
      <Header title="Ad hoc" />
      <Flash error={sp.error} ok={sp.ok} />
      <div className="seg links" style={{ maxWidth: 260, marginBottom: 14 }}>
        {years.map((y) => <Link key={y} href={`/adhoc?y=${y}`} aria-current={y === year ? "page" : undefined}>{y}</Link>)}
      </div>

      <section className="hero">
        <div className="h-label">{year}</div>
        <div className="h-value">{money(total, base)}</div>
        {budget > 0 ? (
          <>
            <div className="bar-track" style={{ margin: "10px 0 6px" }}><div className="bar-fill" style={{ width: `${Math.min(100, (total / budget) * 100)}%`, background: total > budget ? "var(--bad)" : undefined }} /></div>
            <div className="h-foot">{total > budget ? <span className="bad">{money(total - budget, base)} over</span> : `${money(budget - total, base)} left`} of {money(budget, base)}</div>
          </>
        ) : <div className="h-foot">no yearly budget</div>}
      </section>

      {buckets.map((b) => {
        const list = byBucket.get(b.id) ?? [];
        const spent = sum(list);
        return (
          <section key={b.id}>
            <h2 className="section-title" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              {b.name} <span className="num small" style={{ fontWeight: 600 }}>{money(spent, base)}{b.yearly_budget ? <span className="faint"> / {money(b.yearly_budget, base)}</span> : null}</span>
            </h2>
            {b.yearly_budget ? <div className="bar-track" style={{ margin: "-4px 4px 10px" }}><div className="bar-fill" style={{ width: `${Math.min(100, (spent / b.yearly_budget) * 100)}%`, background: spent > b.yearly_budget ? "var(--bad)" : undefined }} /></div> : null}
            <div className="list">
              {list.length === 0 && <div className="row empty">Nothing in {year}</div>}
              {list.map((r) => (
                <Link className="row" href={`/transactions/${r.id}`} key={r.id}>
                  <div className="main"><div className="title">{r.merchant ?? "—"}</div><div className="subtitle">{sgtDate(r.occurred_at)}</div></div>
                  <div className="trail num"><div>{money(r.amount, r.currency)}</div>{r.currency !== base && <div className="subtitle">{money(r.base_amount, base)}</div>}</div>
                  <IconChevronRight className="chev" />
                </Link>
              ))}
            </div>
            {b.id !== "none" && (
              <details className="addmore">
                <summary className="btn plain" style={{ width: "100%" }}>Edit bucket</summary>
                <form action={saveBucket} className="card">
                  <input type="hidden" name="id" value={b.id} /><input type="hidden" name="y" value={year} />
                  <div className="fields">
                    <label className="field"><span>Name</span><input name="name" defaultValue={b.name} required maxLength={60} /></label>
                    <label className="field"><span>Yearly budget ({base})</span><input name="budget" type="number" inputMode="decimal" min="0" defaultValue={b.yearly_budget ?? ""} /></label>
                  </div>
                  <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}><button className="btn primary">Save</button></div>
                </form>
              </details>
            )}
          </section>
        );
      })}

      <details className="addmore">
        <summary className="btn" style={{ width: "100%" }}><IconPlus />New bucket</summary>
        <form action={saveBucket} className="card">
          <input type="hidden" name="y" value={year} />
          <div className="fields">
            <label className="field"><span>Name</span><input name="name" required maxLength={60} placeholder="Car" /></label>
            <label className="field"><span>Yearly budget ({base})</span><input name="budget" type="number" inputMode="decimal" min="0" /></label>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}><button className="btn primary">Add</button></div>
        </form>
      </details>
    </Shell>
  );
}
