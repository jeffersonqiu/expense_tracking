/**
 * The comparison window for "vs last month". For a month still in progress, last month
 * is cut at the same point (e.g. 1–7 Nov against 1–7 Dec); a finished month compares
 * with the whole previous month.
 */
export function comparableWindow(cur: { start: string; end: string }, prev: { start: string; end: string }, nowMs = Date.now()) {
  const s = new Date(cur.start).getTime(), e = new Date(cur.end).getTime();
  if (nowMs <= s || nowMs >= e) return { end: prev.end, partialDay: null as number | null };
  const cut = Math.min(new Date(prev.start).getTime() + (nowMs - s), new Date(prev.end).getTime());
  const day = Math.ceil((nowMs - s) / 86400e3); // days elapsed, today included
  return { end: new Date(cut).toISOString(), partialDay: day };
}
