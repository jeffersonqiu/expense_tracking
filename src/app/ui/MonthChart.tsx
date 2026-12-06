import Link from "next/link";
import { money } from "@/lib/format";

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

export interface MonthPoint { ym: string; v: number }

/**
 * Monthly totals as a single line, only for months that have data (up to 12).
 * Each month links to itself; the selected month carries its value. A month still
 * in progress is drawn hollow with a dashed segment, so it doesn't read as a drop.
 */
export function MonthChart({ points, selected, partial, avg = null, base }: {
  points: MonthPoint[];        // consecutive months, oldest first
  selected: string;            // "YYYY-MM"
  partial: string | null;      // month in progress
  avg?: number | null;         // drawn as a dashed reference line
  base: string;
}) {
  const n = points.length;
  if (!n) return null;
  const W = 340, H = 156, L = 30, R = 10, T = 24, B = 22;
  const pw = W - L - R, ph = H - T - B;
  const colW = pw / n;
  const top = niceMax(Math.max(0, avg ?? 0, ...points.map((p) => p.v)));
  const x = (i: number) => L + colW * (i + 0.5);
  const y = (v: number) => T + ph - (ph * Math.max(0, v)) / top;
  const pts = points.map((p, i) => ({ ...p, i, cx: x(i), cy: y(p.v), m: Number(p.ym.slice(5, 7)) - 1 }));
  const solid = pts.filter((p) => p.ym !== partial);
  const last = pts.find((p) => p.ym === partial);
  const prevOfLast = last && last.i > 0 ? pts[last.i - 1] : undefined;
  const path = (list: typeof pts) => list.map((p, k) => `${k ? "L" : "M"}${p.cx.toFixed(1)},${p.cy.toFixed(1)}`).join("");
  const sel = pts.find((p) => p.ym === selected);
  const label = (p: (typeof pts)[number]) => (n <= 6 ? NAMES[p.m] : NAMES[p.m]!.slice(0, 1));
  // A new year inside the window gets a faint divider and its year.
  const yearStarts = pts.filter((p) => p.i > 0 && p.m === 0);
  const halo = { paintOrder: "stroke" as const, stroke: "var(--card)", strokeWidth: 4, strokeLinejoin: "round" as const };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Monthly by month" style={{ display: "block", overflow: "visible" }}>
      {[0, top / 2, top].map((g) => (
        <g key={g}>
          <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} style={{ stroke: "var(--sep)", strokeWidth: 1 }} />
          <text x={L - 6} y={y(g) + 3.5} textAnchor="end" style={{ fill: "var(--label-3)", fontSize: 10 }}>{short(g)}</text>
        </g>
      ))}
      {yearStarts.map((p) => (
        <g key={p.ym}>
          <line x1={p.cx - colW / 2} x2={p.cx - colW / 2} y1={T - 8} y2={T + ph} style={{ stroke: "var(--sep)", strokeWidth: 1 }} />
          <text x={p.cx - colW / 2 + 4} y={T - 10} style={{ fill: "var(--label-3)", fontSize: 10 }}>{p.ym.slice(0, 4)}</text>
        </g>
      ))}
      {avg != null && avg > 0 && (
        <g>
          <line x1={L} x2={W - R} y1={y(avg)} y2={y(avg)} style={{ stroke: "var(--label-3)", strokeWidth: 1, strokeDasharray: "4 4" }} />
          <text x={L + 2} y={y(avg) - 4} style={{ fill: "var(--label-2)", fontSize: 10, ...halo }}>{`avg ${short(avg)}`}</text>
        </g>
      )}
      {sel && <rect x={sel.cx - Math.min(colW, 44) / 2 + 1} y={T - 20} width={Math.min(colW, 44) - 2} height={ph + 20} rx={6} style={{ fill: "var(--tint-soft)" }} />}
      {solid.length > 1 && <path d={path(solid)} fill="none" style={{ stroke: "var(--bar)", strokeWidth: 2, strokeLinejoin: "round", strokeLinecap: "round" }} />}
      {last && prevOfLast && (
        <line x1={prevOfLast.cx} y1={prevOfLast.cy} x2={last.cx} y2={last.cy} style={{ stroke: "var(--bar)", strokeWidth: 2, strokeDasharray: "3 4", strokeLinecap: "round" }} />
      )}
      {pts.map((p) => (
        <circle key={p.ym} cx={p.cx} cy={p.cy} r={p.ym === selected ? 4.5 : 3}
          style={{ fill: p.ym === partial ? "var(--card)" : "var(--bar)", stroke: p.ym === partial ? "var(--bar)" : "var(--card)", strokeWidth: 2 }} />
      ))}
      {sel && (
        <text x={Math.min(W - R - 2, Math.max(L + 2, sel.cx))} y={Math.max(11, sel.cy - 10)}
          textAnchor={sel.cx > W - R - 30 ? "end" : sel.cx < L + 30 ? "start" : "middle"}
          style={{ fill: "var(--label)", fontSize: 11, fontWeight: 600, ...halo }}>{short(sel.v)}</text>
      )}
      {pts.map((p) => (
        <Link key={p.ym} href={`/?m=${p.ym}`} scroll={false} aria-label={`${NAMES[p.m]} ${p.ym.slice(0, 4)}`}>
          <title>{`${NAMES[p.m]} ${p.ym.slice(0, 4)} · ${money(p.v, base)}`}</title>
          <rect x={L + p.i * colW} y={0} width={colW} height={H} fill="transparent" />
          <text x={p.cx} y={H - 6} textAnchor="middle"
            style={{ fill: p.ym === selected ? "var(--label)" : "var(--label-3)", fontSize: 10.5, fontWeight: p.ym === selected ? 700 : 500 }}>{label(p)}</text>
        </Link>
      ))}
    </svg>
  );
}
