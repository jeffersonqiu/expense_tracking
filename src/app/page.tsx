import Link from "next/link";
import { getContext, monthRange, shiftMonth } from "@/lib/server/context";
import { firstMonth, householdMonth, monthSplit, monthsSplit, personalMonth, type MonthSplit } from "@/lib/server/summary";
import { MonthChart } from "./ui/MonthChart";
import { money, sgtDate, spendValue } from "@/lib/format";
import { Shell, Header } from "./ui/Shell";
import { MonthStepper, monthLabel } from "./ui/MonthStepper";
import { IconAlert, IconBriefcase, IconChart, IconChevronRight, IconGear, IconHouse, IconInbox, IconHeart, IconPeople, IconPerson, IconPlane, IconWallet, IconWrench } from "./ui/Icons";
import { tripTotals, sumTotals } from "@/lib/server/trips";
import { comparableWindow } from "@/lib/dates";
import { getPlanLines, planMonth } from "@/lib/server/plan";
import { PlanList } from "./plan/PlanList";

export default async function Summary({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const sp = await searchParams;
  const { db, uid, profile, categories, households, trips, adhocBuckets, pendingCount } = await getContext();
  const base = profile?.base_currency ?? "SGD";
  const { ym, start, end } = monthRange(sp.m);
  const prev = monthRange(shiftMonth(ym, -1));
  const hh = households[0];

  const [personal, prevPersonal, household, heartbeat, claims, shares, owed, recent, cardPay, invested] = await Promise.all([
    personalMonth(db, uid, start, end),
    personalMonth(db, uid, prev.start, prev.end),
    hh ? householdMonth(db, hh.id, start, end) : Promise.resolve(null),
    db.from("script_heartbeats").select("last_seen_at").eq("user_id", uid).eq("source", "main").maybeSingle(),
    db.from("transactions").select("base_amount").eq("user_id", uid).eq("allocation", "work").eq("status", "confirmed").eq("kind", "spend").is("duplicate_of", null).or("claim_status.is.null,claim_status.neq.reimbursed"),
    db.from("shared_shares").select("amount, transactions!inner(fx_rate, status)").eq("user_id", uid).is("settled_at", null),
    hh ? db.from("transactions").select("base_amount, kind").eq("household_id", hh.id).eq("allocation", "household").eq("status", "confirmed").is("reimbursed_at", null).neq("user_id", hh.owner_id).or("household_pot.is.null,household_pot.neq.settle") : Promise.resolve({ data: [] as { base_amount: number | null; kind: string }[] }),
    db.from("transactions").select("id, occurred_at, merchant, amount, currency, kind, category_id").eq("user_id", uid).eq("status", "confirmed").neq("kind", "card_payment").gte("occurred_at", start).lt("occurred_at", end).order("occurred_at", { ascending: false }).limit(5),
    db.from("transactions").select("base_amount").eq("user_id", uid).eq("status", "confirmed").eq("kind", "card_payment").gte("occurred_at", start).lt("occurred_at", end),
    db.from("transactions").select("base_amount, kind").eq("user_id", uid).eq("status", "confirmed").eq("allocation", "investment").gte("occurred_at", start).lt("occurred_at", end),
  ]);
  const investedTotal = (invested.data ?? []).reduce((s, r) => s + (r.kind === "refund" ? -1 : 1) * Number(r.base_amount ?? 0), 0);
  const cardPaid = (cardPay.data ?? []).reduce((s, r) => s + Number(r.base_amount ?? 0), 0);

  const year = ym.slice(0, 4);
  const yearTrips = trips.filter((t) => t.start_date.startsWith(year));
  const tripYear = sumTotals([...(await tripTotals(db, yearTrips)).values()]);
  // Ad hoc is tracked by year, so the overview counts the whole year so far.
  const adhocRows = await db.from("transactions").select("base_amount, kind").eq("user_id", uid).eq("status", "confirmed")
    .eq("allocation", "adhoc").is("duplicate_of", null).gte("occurred_at", new Date(Date.UTC(Number(year), 0, 1, -8)).toISOString()).lt("occurred_at", new Date(Date.UTC(Number(year) + 1, 0, 1, -8)).toISOString());
  const adhocYear = (adhocRows.data ?? []).reduce((s, r) => s + spendValue(r.kind, r.base_amount == null ? null : Number(r.base_amount)), 0);
  const adhocBudget = adhocBuckets.reduce((s, b) => s + (b.yearly_budget ?? 0), 0);
  const claimTotal = (claims.data ?? []).reduce((s, r) => s + Number(r.base_amount ?? 0), 0);
  const owedToMe = (shares.data ?? []).reduce((s, r) => {
    const tx = r.transactions as unknown as { fx_rate: number | null; status: string };
    return tx.status === "confirmed" ? s + Number(r.amount) * Number(tx.fx_rate ?? 0) : s;
  }, 0);
  const owedToMembers = (owed.data ?? []).reduce((s, r) => s + (r.kind === "refund" ? -1 : 1) * Number(r.base_amount ?? 0), 0);
  const lastSeen = heartbeat.data?.last_seen_at ? new Date(heartbeat.data.last_seen_at) : null;
  const stale = !lastSeen || Date.now() - lastSeen.getTime() > 24 * 3600e3;

  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const cats = [...personal.byCategory.entries()]
    .map(([id, v]) => ({ id, name: catName.get(id ?? "") ?? "Uncategorised", v }))
    .filter((c) => c.v > 0)
    .sort((a, b) => b.v - a.v);
  const maxCat = Math.max(1, ...cats.map((c) => c.v));
  // A month in progress compares with the same days of last month.
  const cmp = comparableWindow({ start, end }, prev);
  const [split, prevSplit] = await Promise.all([
    monthSplit(db, uid, hh?.id ?? null, start, end),
    monthSplit(db, uid, hh?.id ?? null, prev.start, cmp.end),
  ]);
  const totalDelta = split.total - prevSplit.total;
  const monthName = monthLabel(ym).split(" ")[0];
  const prevName = monthLabel(prev.ym).split(" ")[0];
  const prevLabel = cmp.partialDay ? `1–${cmp.partialDay} ${(prevName ?? "").slice(0, 3)}` : prevName;
  // Only months that have data: from the first tracked month to now.
  const curYm = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 7);
  const firstYm = (await firstMonth(db, uid, hh?.id ?? null)) ?? curYm;
  // Chart: up to 12 months ending now (or 11 months after the month shown, if it's older).
  const chartEnd = ym < shiftMonth(curYm, -11) ? shiftMonth(ym, 11) : curYm;
  const chartStart = [firstYm, shiftMonth(chartEnd, -11)].sort().at(-1)!;
  const yearFrom = [firstYm, `${year}-01`].sort().at(-1)!;
  const yearTo = [curYm, `${year}-12`].sort()[0]!;
  const fetchFrom = [chartStart, yearFrom].sort()[0]!, fetchTo = [chartEnd, yearTo].sort().at(-1)!;
  const byMonth = fetchFrom <= fetchTo ? await monthsSplit(db, uid, hh?.id ?? null, fetchFrom, fetchTo) : new Map<string, MonthSplit>();
  const points = [...byMonth].filter(([k]) => k >= chartStart && k <= chartEnd).map(([k, m]) => ({ ym: k, v: m.total }));
  const yearMonths = [...byMonth].filter(([k]) => k >= yearFrom && k <= yearTo);
  const monthlyYear = yearMonths.reduce((t, [, m]) => t + m.total, 0);
  // An average needs at least two full months to mean anything.
  const fullMonths = points.filter((p) => p.ym !== curYm);
  const avgMonth = fullMonths.length >= 2 ? fullMonths.reduce((t, p) => t + p.v, 0) / fullMonths.length : null;
  const short3 = (k: string) => new Intl.DateTimeFormat("en-SG", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, 1)));
  const trackedSpan = yearFrom <= yearTo ? (yearFrom === yearTo ? short3(yearFrom) : `${short3(yearFrom)}–${short3(yearTo)}`) : null;
  const yearTotal = monthlyYear + tripYear.personal.total + adhocYear;
  const planLines = await getPlanLines(db, uid, categories);
  const plan = planLines.some((l) => l.amount > 0) ? await planMonth(db, uid, hh?.id ?? null, planLines, ym, start, end) : null;

  return (
    <Shell active="summary" pending={pendingCount}>
      <Header title="Summary">
        <Link href="/settings" className="btn icon gear-link" aria-label="Settings"><IconGear /></Link>
      </Header>

      {stale && (
        <Link href="/settings" className="banner warn" style={{ color: "var(--label)" }}>
          <IconAlert />
          <span className="grow">{lastSeen ? "Gmail connector hasn't checked in for over a day." : "Connect Gmail to start capturing spending."}</span>
          <IconChevronRight className="chev" />
        </Link>
      )}
      {pendingCount > 0 && (
        <Link href="/review" className="banner" style={{ color: "var(--label)" }}>
          <span className="avatar tint" style={{ width: 28, height: 28 }}><IconInbox /></span>
          <span className="grow"><strong>{pendingCount}</strong> {pendingCount === 1 ? "spend" : "spends"} waiting for review</span>
          <IconChevronRight className="chev" />
        </Link>
      )}

      {claimTotal > 0 && (
        <Link href="/balances" className="banner" style={{ color: "var(--label)" }}>
          <span className="avatar tint" style={{ width: 28, height: 28 }}><IconBriefcase /></span>
          <span className="grow"><strong>{claims.data?.length}</strong> work {claims.data?.length === 1 ? "claim" : "claims"} · {money(claimTotal, base)}</span>
          <IconChevronRight className="chev" />
        </Link>
      )}

      {/* The year: one total, and the three parts that add up to it. */}
      <h2 className="section-title">{year}</h2>
      <section className="hero" aria-label={`${year} total`}>
        <div className="h-label">Total</div>
        <div className="h-value">{money(yearTotal, base)}</div>
      </section>
      <div className="list">
        {([
          ["Monthly", monthlyYear, trackedSpan, `/transactions?m=${ym}`, IconWallet],
          ["Trips", tripYear.personal.total, null, "/trips", IconPlane],
          ["Ad hoc", adhocYear, adhocBudget ? `of ${money(adhocBudget, base)}` : null, `/adhoc?y=${year}`, IconWrench],
        ] as const).map(([label, v, sub, href, Icon]) => (
          <Link className="row" href={href} key={label}>
            <span className="avatar tint"><Icon /></span>
            <div className="main"><div className="title">{label}</div>{sub && <div className="subtitle">{sub}</div>}</div>
            <div className="trail num">{money(v, base)}<span className="small faint num" style={{ marginLeft: 8 }}>{yearTotal > 0 ? Math.round((v / yearTotal) * 100) : 0}%</span></div>
            <IconChevronRight className="chev" />
          </Link>
        ))}
      </div>

      {/* The month: monthly spending, its trend, then the three parts that add up to it. */}
      <div className="month-bar">
        <MonthStepper ym={ym} path="/" keepScroll className="wide" min={firstYm} max={curYm} />
      </div>
      <section className="hero" aria-label="Monthly spending">
        <div className="h-label">Monthly</div>
        <div className="h-value">{money(split.total, base)}</div>
        <div className="h-foot">
          {prevSplit.total > 0
            ? Math.abs(totalDelta) < 0.005 ? `Same as ${prevLabel}` : <>{money(Math.abs(totalDelta), base)} {totalDelta > 0 ? "more" : "less"} than {prevLabel}</>
            : null}
        </div>
        <div style={{ marginTop: 14 }}>
          <MonthChart points={points} selected={ym} partial={curYm} avg={avgMonth} base={base} />
        </div>
      </section>

      <div className="list">
        {([
          ["Personal", split.personal, `/transactions?m=${ym}&alloc=personal`, IconPerson],
          ["Household", split.household, `/household?m=${ym}`, IconHouse],
          ["Giving", split.giving, `/giving?m=${ym}`, IconHeart],
        ] as const).map(([label, v, href, Icon]) => (
          <Link className="row" href={href} key={label}>
            <span className="avatar tint"><Icon /></span>
            <div className="main"><div className="title">{label}</div></div>
            <div className="trail num">{money(v, base)}<span className="small faint num" style={{ marginLeft: 8 }}>{split.total > 0 ? Math.round((v / split.total) * 100) : 0}%</span></div>
            <IconChevronRight className="chev" />
          </Link>
        ))}
      </div>

      <h2 className="section-title">Irregular</h2>
      <div className="list">
        {([
          ["Trips", split.trip, `/transactions?m=${ym}&alloc=trip`, IconPlane],
          ["Ad hoc", split.adhoc, `/adhoc?y=${year}`, IconWrench],
        ] as const).map(([label, v, href, Icon]) => (
          <Link className="row" href={href} key={label}>
            <span className="avatar"><Icon /></span>
            <div className="main"><div className="title">{label}</div></div>
            <div className="trail num">{money(v, base)}</div>
            <IconChevronRight className="chev" />
          </Link>
        ))}
      </div>

      <h2 className="section-title">Not spending</h2>
      <div className="list">
        {([
          ["Work", split.work, "/balances", IconBriefcase, claimTotal > 0 ? `${money(claimTotal, base)} to claim` : null],
          ["Invested", split.investment, `/transactions?m=${ym}&alloc=investment`, IconChart, null],
          ["Card payments", split.cardPayments, `/transactions?m=${ym}&status=cards`, IconWallet, null],
        ] as const).map(([label, v, href, Icon, foot]) => (
          <Link className="row" href={href} key={label}>
            <span className="avatar"><Icon /></span>
            <div className="main"><div className="title">{label}</div>{foot && <div className="subtitle">{foot}</div>}</div>
            <div className="trail num">{money(v, base)}</div>
            <IconChevronRight className="chev" />
          </Link>
        ))}
      </div>

      <h2 className="section-title" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        Budgets <Link href={plan ? `/plan?m=${ym}` : "/plan/edit"} className="small" style={{ fontWeight: 500 }}>{plan ? "Plan" : "Set up"}</Link>
      </h2>
      {plan ? (
        <>
          <Link href={`/plan?m=${ym}`} className="hero" style={{ display: "block", color: "var(--label)" }}>
            <div className="h-label">Monthly budget</div>
            <div className="h-value" style={{ fontSize: 30 }}>
              {plan.monthSpent > plan.monthBudget ? <span className="bad">{money(plan.monthSpent - plan.monthBudget, base)} over</span> : `${money(plan.monthBudget - plan.monthSpent, base)} left`}
            </div>
            <div className="bar-track" style={{ margin: "8px 0 6px" }}><div className="bar-fill" style={{ width: `${plan.monthBudget > 0 ? Math.min(100, (plan.monthSpent / plan.monthBudget) * 100) : 0}%`, background: plan.monthSpent > plan.monthBudget ? "var(--bad)" : undefined }} /></div>
            <div className="h-foot">{money(plan.monthSpent, base)} of {money(plan.monthBudget, base)}</div>
          </Link>
          <PlanList rows={plan.rows} base={base} ym={ym} unbudgeted={plan.unbudgeted} />
        </>
      ) : (
        <div className="list">
          <Link className="row" href="/plan/edit">
            <div className="main"><div className="title">No budgets</div></div>
            <IconChevronRight className="chev" />
          </Link>
        </div>
      )}
      {(owedToMe > 0 || (hh && hh.owner_id === uid && owedToMembers > 0)) && (
        <div className="tiles" style={{ marginTop: 12 }}>
          {owedToMe > 0 && (
            <Link href="/balances" className="tile">
              <div className="t-label"><IconPeople />Owed to you</div>
              <div className="t-value">{money(owedToMe, base)}</div>
            </Link>
          )}
          {hh && hh.owner_id === uid && owedToMembers > 0 && (
            <Link href="/household" className="tile">
              <div className="t-label"><IconHouse />To reimburse</div>
              <div className="t-value">{money(owedToMembers, hh.currency)}</div>
            </Link>
          )}
        </div>
      )}

      <h2 className="section-title">Personal by category</h2>
      <div className="list bars">
        {cats.length === 0 && <div className="row empty">No personal spending this month</div>}
        {cats.map((c) => (
          <Link className="row" key={c.name} href={`/transactions?m=${ym}&alloc=personal&cat=${c.id ?? "none"}`}>
            <div className="main"><div className="title">{c.name}</div></div>
            <div className="trail">
              <span className="num">{money(c.v, base)}</span>{" "}
              <span className="small faint num">{personal.total > 0 ? Math.round((c.v / personal.total) * 100) : 0}%</span>
            </div>
            <div className="bar-track"><div className="bar-fill" style={{ width: `${(c.v / maxCat) * 100}%` }} /></div>
          </Link>
        ))}
      </div>

      <h2 className="section-title" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        Recent <Link href="/transactions" className="small" style={{ fontWeight: 500 }}>See all</Link>
      </h2>
      <div className="list">
        {(recent.data ?? []).length === 0 && <div className="row empty">Nothing accepted yet this month.</div>}
        {(recent.data ?? []).map((t) => (
          <Link className="row" href={`/transactions/${t.id}`} key={t.id}>
            <div className="avatar">{(t.merchant ?? "?").trim().charAt(0).toUpperCase()}</div>
            <div className="main">
              <div className="title">{t.merchant ?? "—"}</div>
              <div className="subtitle">{catName.get(t.category_id) ?? (t.kind === "spend" ? "Uncategorised" : t.kind)} · {sgtDate(t.occurred_at)}</div>
            </div>
            <div className="trail num">
              <span className={t.kind === "refund" ? "good" : undefined}>{t.kind === "refund" ? "+" : ""}{money(t.amount, t.currency)}</span>
            </div>
          </Link>
        ))}
      </div>
    </Shell>
  );
}
