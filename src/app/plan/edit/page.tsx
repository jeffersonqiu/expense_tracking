import Link from "next/link";
import { getContext } from "@/lib/server/context";
import { getPlanLines } from "@/lib/server/plan";
import { sourceOptions } from "@/lib/plan";
import { Shell, Header } from "../../ui/Shell";
import { IconChevronRight } from "../../ui/Icons";
import { Flash } from "../../Flash";
import { savePlan } from "../../actions";

export const metadata = { title: "Edit plan · Expenses" };

export default async function EditPlan({ searchParams }: { searchParams: Promise<{ error?: string; fill?: string }> }) {
  const sp = await searchParams;
  const { db, uid, profile, categories, adhocBuckets, pendingCount } = await getContext();
  const base = profile?.base_currency ?? "SGD";
  const lines = await getPlanLines(db, uid, categories);
  const options = sourceOptions(categories, adhocBuckets);
  // ?fill=Name:123,Other:45 prefills amounts by line name (only while the plan is still empty).
  const fill = new Map(lines.every((l) => l.amount === 0)
    ? (sp.fill ?? "").split(",").map((p) => p.split(":")).filter((p) => p.length === 2).map(([k, v]) => [k!.trim().toLowerCase(), v!.trim()] as const)
    : []);
  const groups = [...new Set(lines.map((l) => l.grp))];

  const Line = ({ i, l }: { i: number; l?: (typeof lines)[number] }) => (
    <div className="pline">
      {l && <input type="hidden" name={`id.${i}`} value={l.id} />}
      <div className="irow">
        <input className="pname" name={`name.${i}`} defaultValue={l?.name ?? ""} placeholder={l ? undefined : "New line"} maxLength={60} aria-label="Name" />
        <span className="irow-value">
          <input name={`amount.${i}`} type="number" inputMode="decimal" min="0" step="0.01" defaultValue={(l && fill.get(l.name.toLowerCase())) || (l && l.amount ? l.amount : "")} placeholder="0" aria-label={`Amount (${base})`} />
        </span>
        <label className="ptoggle" aria-label="Options"><input type="checkbox" className="tog" /><IconChevronRight /></label>
      </div>
      <div className="popts">
        <div className="fields">
          <label className="field"><span>Group</span><input name={`grp.${i}`} defaultValue={l?.grp ?? groups[groups.length - 1] ?? ""} maxLength={40} /></label>
          <label className="field"><span>Spends</span>
            <select name={`source.${i}`} defaultValue={l?.source ?? "none"}>
              {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label className="field"><span>Compare</span>
            <select name={`period.${i}`} defaultValue={l?.period ?? "month"}>
              <option value="month">Monthly</option>
              <option value="year">Year to date</option>
            </select>
          </label>
          <label className="field"><span>Merchant keywords</span><input name={`keywords.${i}`} defaultValue={l?.keywords ?? ""} maxLength={200} placeholder="axa, singlife" /></label>
          {l && <label className="check bad" style={{ gridColumn: "1 / -1" }}><input type="checkbox" name={`delete.${i}`} />Delete</label>}
        </div>
      </div>
    </div>
  );

  return (
    <Shell active="plan" pending={pendingCount}>
      <Header title="Edit plan">
        <Link href="/plan" className="btn plain">Cancel</Link>
      </Header>
      <Flash error={sp.error} />
      <form action={savePlan} className="plan-form">
        <input type="hidden" name="count" value={lines.length + 1} />
        {groups.map((g) => (
          <section key={g}>
            <h2 className="section-title">{g || "Other"}</h2>
            <div className="igroup">
              {lines.map((l, i) => (l.grp === g ? <Line key={l.id} i={i} l={l} /> : null))}
            </div>
          </section>
        ))}
        <h2 className="section-title">New</h2>
        <div className="igroup"><Line i={lines.length} /></div>
        <div style={{ marginTop: 20 }}><button className="btn primary large" style={{ width: "100%" }}>Save plan</button></div>
      </form>
    </Shell>
  );
}
