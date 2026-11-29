"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const PULL = 70;          // px to pull before it refreshes
const AWAY_MS = 30_000;   // refresh on return after this long in the background
const POLL_MS = 30_000;   // Review: check for new spends this often

/**
 * Keeps pages current in the home-screen app (no browser pull-to-refresh there):
 * pull down at the top to refresh, refresh when coming back to the app, and on
 * Review, pull in new spends as they arrive.
 */
export function LiveRefresh({ watchPending = false }: { watchPending?: boolean }) {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const start = useRef<number | null>(null);
  const hiddenAt = useRef<number | null>(null);
  const seen = useRef<string | null>(null);
  const pulled = useRef(0);

  const refresh = () => {
    setBusy(true);
    router.refresh();
    setTimeout(() => setBusy(false), 900);
  };

  // Pull to refresh (only from the very top, only a mostly-vertical drag).
  useEffect(() => {
    let startX = 0;
    const down = (e: TouchEvent) => {
      if (window.scrollY > 0 || e.touches.length !== 1) return;
      const el = e.target as Element | null;
      if (el?.closest?.(".sheet, select, input, textarea, .qpick-line")) return;
      start.current = e.touches[0]!.clientY;
      startX = e.touches[0]!.clientX;
    };
    const move = (e: TouchEvent) => {
      if (start.current == null) return;
      const dy = e.touches[0]!.clientY - start.current;
      const dx = Math.abs(e.touches[0]!.clientX - startX);
      pulled.current = dy <= 0 || dx > dy || window.scrollY > 0 ? 0 : Math.min(110, dy * 0.5);
      setPull(pulled.current);
    };
    const up = () => {
      const go = start.current != null && pulled.current >= PULL;
      start.current = null;
      pulled.current = 0;
      setPull(0);
      if (go) refresh();
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", up);
    window.addEventListener("touchcancel", up);
    return () => {
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", up);
      window.removeEventListener("touchcancel", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coming back to the app after a while: refresh.
  useEffect(() => {
    const vis = () => {
      if (document.visibilityState === "hidden") hiddenAt.current = Date.now();
      else if (hiddenAt.current && Date.now() - hiddenAt.current > AWAY_MS) refresh();
    };
    document.addEventListener("visibilitychange", vis);
    return () => document.removeEventListener("visibilitychange", vis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Review: new spends arrive every few minutes from Gmail; pull them in.
  useEffect(() => {
    if (!watchPending) return;
    let stop = false;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/pending", { cache: "no-store" });
        if (!r.ok) return;
        const j = (await r.json()) as { count: number; newest: string | null };
        const sig = `${j.newest}`;
        if (seen.current !== null && sig !== seen.current && !stop) router.refresh();
        seen.current = sig;
      } catch { /* offline: try again next time */ }
    };
    check();
    const t = setInterval(check, POLL_MS);
    return () => { stop = true; clearInterval(t); };
  }, [watchPending, router]);

  const shown = busy ? 1 : Math.min(1, pull / PULL);
  return (
    <div className={`ptr${busy ? " busy" : ""}`} aria-hidden={!busy && pull === 0}
      style={{ transform: `translate(-50%, ${busy ? 12 : Math.max(-40, pull - 40)}px)`, opacity: shown }}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
        style={{ transform: `rotate(${busy ? 0 : pull * 4}deg)` }}>
        <path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 4v5h-5" />
      </svg>
    </div>
  );
}
