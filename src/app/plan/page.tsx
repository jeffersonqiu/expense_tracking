import Link from "next/link";
import { getContext, monthRange } from "@/lib/server/context";
import { getPlanLines, planMonth } from "@/lib/server/plan";
import { money } from "@/lib/format";
import { Shell, Header } from "../ui/Shell";
import { MonthStepper, monthLabel } from "../ui/MonthStepper";
import { Flash } from "../Flash";
import { PlanList } from "./PlanList";

export const metadata = { title: "Plan · Expenses" };

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ m?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const { db, uid, profile, categories, households, pendingCount } = await getContext();
  const base = profile?.base_currency ?? "SGD";
  const { ym, start, end } = monthRange(sp.m);
  const lines = await getPlanLines(db, uid, categories);
  const plan = await planMonth(db, uid, households[0]?.id ?? null, lines, ym, start, end);
  const monthName = monthLabel(ym).split(" ")[0];
  const left = plan.monthBudget - plan.monthActual;

  return (
    <Shell active="plan" pending={pendingCount}>
      <Header title="Plan">
        <MonthStepper ym={ym} path="/plan" />
        <Link href="/plan/edit" className="btn plain">Edit</Link>
      </Header>
      <Flash error={sp.error} ok={sp.ok} />

      <section className="hero">
        <div className="h-label">{monthName}</div>
        <div className="h-value">{money(plan.monthActual, base)}</div>
        <div className="bar-track" style={{ margin: "10px 0 6px" }}>
          <div className="bar-fill" style={{ width: `${plan.monthBudget > 0 ? Math.min(100, (plan.monthActual / plan.monthBudget) * 100) : 0}%`, background: left < 0 ? "var(--bad)" : undefined }} />
        </div>
        <div className="h-foot">{left < 0 ? <span className="bad">{money(-left, base)} over</span> : `${money(left, base)} left`} of {money(plan.monthBudget, base)}</div>
      </section>

      <div style={{ marginTop: 20 }}><PlanList rows={plan.rows} base={base} ym={ym} /></div>

      {plan.unplanned !== 0 && (
        <>
          <h2 className="section-title">Unplanned</h2>
          <div className="list">
            <Link className="row" href={`/transactions?m=${ym}`}>
              <div className="main"><div className="title">{monthName}</div></div>
              <div className="trail num">{money(plan.unplanned, base)}</div>
            </Link>
          </div>
        </>
      )}
    </Shell>
  );
}
