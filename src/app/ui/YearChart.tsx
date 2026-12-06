import Link from "next/link";
import { money } from "@/lib/format";

const MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Axis label: 4,200 -> "4.2k". */
function short(v: number): string {
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10_000 ? 0 : 1).replace(/\.0$/, "")}k`;
  return String(Math.round(v));
}

/** A round axis top a little above the largest value. */
function niceMax(v: number): number {
  if (v <= 0) return 100;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/**
 * Monthly totals for one year as a single line. Each month column links to that
 * month; the selected month carries its value. A month still in progress is drawn
 * hollow with a dashed segment, so it doesn't read as a drop.
 */
export function YearChart({ values, year, selected, partial, avg = null, base }: {
  values: (number | null)[];   // 12 entries; null = not reached yet
  year: number;
  selected: number | null;     // 0-11 when the month shown is in this year
  partial: number | null;      // month in progress
  avg?: number | null;         // drawn as a dashed reference line
  base: string;
}) {
  const W = 340, H = 156, L = 30, R = 10, T = 24, B = 22;
  const pw = W - L - R, ph = H - T - B;
  const top = niceMax(Math.max(0, avg ?? 0, ...values.map((v) => v ?? 0)));
  const x = (i: number) => L + (pw * (i + 0.5)) / 12;
  const y = (v: number) => T + ph - (ph * Math.max(0, v)) / top;
  const pts = values.map((v, i) => (v == null ? null : { i, v, cx: x(i), cy: y(v) })).filter((p): p is NonNullable<typeof p> => !!p);
  const solid = pts.filter((p) => p.i !== partial);
  const last = pts.find((p) => p.i === partial);
  const prevOfLast = last ? pts.filter((p) => p.i < last.i).at(-1) : undefined;
  const path = (list: typeof pts) => list.map((p, k) => `${k ? "L" : "M"}${p.cx.toFixed(1)},${p.cy.toFixed(1)}`).join("");
  const sel = pts.find((p) => p.i === selected);
  const colW = pw / 12;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${year} by month`} style={{ display: "block", overflow: "visible" }}>
      {[0, top / 2, top].map((g) => (
        <g key={g}>
          <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} style={{ stroke: "var(--sep)", strokeWidth: 1 }} />
          <text x={L - 6} y={y(g) + 3.5} textAnchor="end" style={{ fill: "var(--label-3)", fontSize: 10 }}>{short(g)}</text>
        </g>
      ))}
      {avg != null && avg > 0 && (
        <g>
          <line x1={L} x2={W - R} y1={y(avg)} y2={y(avg)} style={{ stroke: "var(--label-3)", strokeWidth: 1, strokeDasharray: "4 4" }} />
          <text x={L + 2} y={y(avg) - 4} style={{ fill: "var(--label-2)", fontSize: 10 }}>{`avg ${short(avg)}`}</text>
        </g>
      )}
      {sel && <rect x={sel.cx - colW / 2 + 1} y={T - 20} width={colW - 2} height={ph + 20} rx={6} style={{ fill: "var(--tint-soft)" }} />}
      {solid.length > 1 && <path d={path(solid)} fill="none" style={{ stroke: "var(--bar)", strokeWidth: 2, strokeLinejoin: "round", strokeLinecap: "round" }} />}
      {last && prevOfLast && (
        <line x1={prevOfLast.cx} y1={prevOfLast.cy} x2={last.cx} y2={last.cy} style={{ stroke: "var(--bar)", strokeWidth: 2, strokeDasharray: "3 4", strokeLinecap: "round" }} />
      )}
      {pts.map((p) => (
        <circle key={p.i} cx={p.cx} cy={p.cy} r={p.i === selected ? 4.5 : 3}
          style={{ fill: p.i === partial ? "var(--card)" : "var(--bar)", stroke: p.i === partial ? "var(--bar)" : "var(--card)", strokeWidth: 2 }} />
      ))}
      {sel && (
        <text x={Math.min(W - R - 2, Math.max(L + 2, sel.cx))} y={Math.max(11, sel.cy - 10)}
          textAnchor={sel.cx > W - R - 30 ? "end" : sel.cx < L + 30 ? "start" : "middle"}
          style={{ fill: "var(--label)", fontSize: 11, fontWeight: 600 }}>{short(sel.v)}</text>
      )}
      {MONTHS.map((m, i) => (
        <Link key={i} href={`/?m=${year}-${String(i + 1).padStart(2, "0")}`} scroll={false} aria-label={NAMES[i]}>
          <title>{`${NAMES[i]} · ${values[i] == null ? "—" : money(values[i], base)}`}</title>
          <rect x={L + i * colW} y={0} width={colW} height={H} fill="transparent" />
          <text x={x(i)} y={H - 6} textAnchor="middle"
            style={{ fill: i === selected ? "var(--label)" : "var(--label-3)", fontSize: 10.5, fontWeight: i === selected ? 700 : 500 }}>{m}</text>
        </Link>
      ))}
    </svg>
  );
}
