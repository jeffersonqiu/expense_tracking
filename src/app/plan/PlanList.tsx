import Link from "next/link";
import { money } from "@/lib/format";
import { planGroups, type PlanRow } from "@/lib/plan";
import { IconChevronRight } from "../ui/Icons";

function Amounts({ actual, budget, base }: { actual: number; budget: number; base: string }) {
  return (
    <div className="trail num">
      <span className={actual > budget ? "bad" : undefined}>{money(actual, base)}</span>
      <span className="small faint"> / {money(budget, base)}</span>
    </div>
  );
}

function Bar({ actual, budget }: { actual: number; budget: number }) {
  const pct = budget > 0 ? Math.min(100, Math.max(0, (actual / budget) * 100)) : actual > 0 ? 100 : 0;
  return <div className="bar-track"><div className="bar-fill" style={{ width: `${pct}%`, background: actual > budget ? "var(--bad)" : undefined }} /></div>;
}

/** Budget groups (tap to open their lines), then yearly lines. Each line opens what counted toward it. */
export function PlanList({ rows, base, ym, unbudgeted = 0 }: { rows: PlanRow[]; base: string; ym: string; unbudgeted?: number }) {
  const { groups, yearly } = planGroups(rows);
  const lineHref = (r: PlanRow) => `/plan/line/${r.lineIds[0]}?m=${ym}`;
  return (
    <>
      <div className="list bars">
        {groups.map((g) => (
          <details className="pgroup" key={g.name}>
            <summary className="row">
              <div className="main"><div className="title">{g.name}</div></div>
              <Amounts actual={g.actual} budget={g.budget} base={base} />
              <IconChevronRight className="chev" />
              <Bar actual={g.actual} budget={g.budget} />
            </summary>
            <div className="pgroup-lines">
              {g.rows.map((r) => (
                <Link className="row" href={lineHref(r)} key={r.key}>
                  <div className="main"><div className="title">{r.name}</div></div>
                  <Amounts actual={r.actual} budget={r.budget} base={base} />
                  <IconChevronRight className="chev" />
                  <Bar actual={r.actual} budget={r.budget} />
                </Link>
              ))}
            </div>
          </details>
        ))}
        {/* Monthly spending no line covers, so the rows add up to the month's total. */}
        {Math.abs(unbudgeted) >= 0.005 && (
          <Link className="row" href={`/transactions?m=${ym}`}>
            <div className="main"><div className="title">Unbudgeted</div></div>
            <div className="trail num">{money(unbudgeted, base)}</div>
            <IconChevronRight className="chev" />
          </Link>
        )}
      </div>
      {yearly.length > 0 && (
        <>
          <h3 className="section-label" style={{ marginTop: 20 }}>{ym.slice(0, 4)}</h3>
          <div className="list bars">
            {yearly.map((r) => (
              <Link className="row" href={lineHref(r)} key={r.key}>
                <div className="main"><div className="title">{r.name}</div></div>
                <Amounts actual={r.actual} budget={r.budget} base={base} />
                <IconChevronRight className="chev" />
                <Bar actual={r.actual} budget={r.budget} />
              </Link>
            ))}
          </div>
        </>
      )}
    </>
  );
}
