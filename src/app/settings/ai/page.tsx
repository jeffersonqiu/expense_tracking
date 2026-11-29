import Link from "next/link";
import { getContext, monthRange } from "@/lib/server/context";
import { money } from "@/lib/format";
import { Shell, Header } from "../../ui/Shell";
import { MonthStepper, monthLabel } from "../../ui/MonthStepper";
import { IconChevronLeft } from "../../ui/Icons";

export const metadata = { title: "AI usage · Expenses" };

const ACTIONS: Record<string, string> = {
  is_transaction: "Email check",
  extract_transaction: "Amount reading",
  decide: "Categorisation",
  learn: "Learning",
};

/** "anthropic/claude-haiku-5.5" → "Claude Haiku 5.5" */
function modelName(m: string): string {
  const id = m.split("/").pop() ?? m;
  return id.split("-").map((w) => (/^\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}

interface Agg { cost: number; calls: number; tokens: number }
const add = (map: Map<string, Agg>, k: string, cost: number, tokens: number) => {
  const a = map.get(k) ?? { cost: 0, calls: 0, tokens: 0 };
  a.cost += cost; a.calls += 1; a.tokens += tokens;
  map.set(k, a);
};
const fmtTokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const usd = (v: number) => (v > 0 && v < 0.01 ? "<$0.01" : money(v, "USD"));

export default async function AiUsage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const sp = await searchParams;
  const { db, pendingCount } = await getContext();
  const { ym, start, end } = monthRange(sp.m);
  const [usage, settings] = await Promise.all([
    db.from("ai_usage").select("model, purpose, input_tokens, output_tokens, cost_usd").gte("created_at", start).lt("created_at", end).limit(20000),
    db.from("app_settings").select("ai_monthly_cap_usd").single(),
  ]);
  const byAction = new Map<string, Agg>();
  const byPair = new Map<string, Agg>();
  const byModel = new Map<string, Agg>();
  let total = 0;
  for (const u of usage.data ?? []) {
    const cost = Number(u.cost_usd);
    const tokens = (u.input_tokens ?? 0) + (u.output_tokens ?? 0);
    total += cost;
    add(byAction, u.purpose, cost, tokens);
    add(byPair, `${u.purpose}\u0000${u.model}`, cost, tokens);
    add(byModel, u.model, cost, tokens);
  }
  const cap = Number(settings.data?.ai_monthly_cap_usd ?? 1);
  const actions = [...byAction.entries()].sort((a, b) => b[1].cost - a[1].cost);
  const models = [...byModel.entries()].sort((a, b) => b[1].cost - a[1].cost);
  const maxAction = Math.max(0.000001, ...actions.map(([, a]) => a.cost));

  return (
    <Shell active="settings" pending={pendingCount}>
      <Link href="/settings" className="btn plain" style={{ marginLeft: -8 }}><IconChevronLeft />Settings</Link>
      <Header title="AI usage">
        <MonthStepper ym={ym} path="/settings/ai" />
      </Header>

      <section className="hero">
        <div className="h-label">{monthLabel(ym).split(" ")[0]}</div>
        <div className="h-value">{money(total, "USD")}</div>
        <div className="bar-track" style={{ margin: "10px 0 6px" }}>
          <div className="bar-fill" style={{ width: `${Math.min(100, (total / Math.max(0.01, cap)) * 100)}%`, background: total >= cap ? "var(--bad)" : undefined }} />
        </div>
        <div className="h-foot">{total >= cap ? <span className="bad">Cap reached</span> : `${money(cap - total, "USD")} left`} of {money(cap, "USD")} cap</div>
      </section>

      <h2 className="section-title">Actions</h2>
      <div className="list bars">
        {actions.length === 0 && <div className="row empty">No AI calls</div>}
        {actions.map(([purpose, a]) => {
          const pairs = [...byPair.entries()].filter(([k]) => k.startsWith(`${purpose}\u0000`)).sort((x, y) => y[1].cost - x[1].cost);
          return (
            <div className="row" key={purpose}>
              <div className="main">
                <div className="title">{ACTIONS[purpose] ?? purpose}</div>
                <div className="subtitle">{a.calls} {a.calls === 1 ? "call" : "calls"} · {fmtTokens(a.tokens)} tokens</div>
              </div>
              <div className="trail num">{usd(a.cost)}</div>
              <div className="bar-track"><div className="bar-fill" style={{ width: `${(a.cost / maxAction) * 100}%` }} /></div>
              {pairs.map(([k, p]) => (
                <div key={k} className="subtitle" style={{ flexBasis: "100%", display: "flex", justifyContent: "space-between" }}>
                  <span>{modelName(k.split("\u0000")[1]!)} · {p.calls}</span><span className="num">{usd(p.cost)}</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      <h2 className="section-title">Models</h2>
      <div className="list">
        {models.length === 0 && <div className="row empty">No AI calls</div>}
        {models.map(([m, a]) => (
          <div className="row" key={m}>
            <div className="main">
              <div className="title">{modelName(m)}</div>
              <div className="subtitle">{a.calls} {a.calls === 1 ? "call" : "calls"} · {fmtTokens(a.tokens)} tokens</div>
            </div>
            <div className="trail num">{usd(a.cost)}</div>
          </div>
        ))}
      </div>
    </Shell>
  );
}
