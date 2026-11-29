import Link from "next/link";
import { notFound } from "next/navigation";
import { getContext, monthRange } from "@/lib/server/context";
import { getPlanLines, planMonth } from "@/lib/server/plan";
import { money, sgtDate } from "@/lib/format";
import { Shell, Header } from "../../../ui/Shell";
import { MonthStepper, monthLabel } from "../../../ui/MonthStepper";
import { IconChevronLeft, IconChevronRight } from "../../../ui/Icons";

export const metadata = { title: "Budget · Expenses" };

export default async function PlanLinePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { db, uid, profile, categories, households, pendingCount } = await getContext();
  const base = profile?.base_currency ?? "SGD";
  const { ym, start, end } = monthRange(sp.m);
  const lines = await getPlanLines(db, uid, categories);
  const plan = await planMonth(db, uid, households[0]?.id ?? null, lines, ym, start, end);
  const row = plan.rows.find((r) => r.lineIds.includes(id));
  if (!row) notFound();
  const left = row.budget - row.actual;

  return (
    <Shell active="plan" pending={pendingCount}>
      <Link href={`/plan?m=${ym}`} className="btn plain" style={{ marginLeft: -8 }}><IconChevronLeft />Plan</Link>
      <Header title={row.name} sub={row.grp}>
        <MonthStepper ym={ym} path={`/plan/line/${id}`} />
      </Header>

      <section className="hero">
        <div className="h-label">{row.period === "year" ? ym.slice(0, 4) : monthLabel(ym).split(" ")[0]}</div>
        <div className="h-value">{money(row.actual, base)}</div>
        <div className="bar-track" style={{ margin: "10px 0 6px" }}>
          <div className="bar-fill" style={{ width: `${row.budget > 0 ? Math.min(100, Math.max(0, (row.actual / row.budget) * 100)) : 0}%`, background: left < 0 ? "var(--bad)" : undefined }} />
        </div>
        <div className="h-foot">{left < 0 ? <span className="bad">{money(-left, base)} over</span> : `${money(left, base)} left`} of {money(row.budget, base)}</div>
      </section>

      <div className="list" style={{ marginTop: 20 }}>
        {row.txns.length === 0 && <div className="row empty">Nothing yet</div>}
        {row.txns.map((t) => (
          <Link className="row" href={`/transactions/${t.id}`} key={t.id}>
            <div className="main">
              <div className="title">{t.merchant ?? "—"}</div>
              <div className="subtitle">{sgtDate(t.occurred_at)}</div>
            </div>
            <div className="trail num"><span className={t.value < 0 ? "good" : undefined}>{t.value < 0 ? "+" : ""}{money(Math.abs(t.value), base)}</span></div>
            <IconChevronRight className="chev" />
          </Link>
        ))}
      </div>
    </Shell>
  );
}
