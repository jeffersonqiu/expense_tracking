"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { mergeInline, reviewInline, skipInline, undoInline } from "../actions";
import { SwipeCard } from "./SwipeCard";

export interface QueueItem { id: string; merchant: string; amount: string; skipped?: boolean; node: ReactNode }
export interface RecentItem { id: string; merchant: string; amount: string; status: "confirmed" | "rejected" | "merged" }
interface ToastState { key: number; text: string; undoId?: string; skip?: boolean; error?: boolean }

const UndoIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 9h11a5 5 0 0 1 0 10h-3" /><path d="M8 5 4 9l4 4" />
  </svg>
);

/**
 * Review in focus mode: one spend at a time, decided on the phone first. A card
 * disappears the moment you accept/reject it and the server catches up in the
 * background; Undo brings it straight back.
 */
export function ReviewQueue({ items, recent, empty, total, action }: {
  items: QueueItem[]; recent: RecentItem[]; empty: ReactNode; total: number; action?: ReactNode;
}) {
  const router = useRouter();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [gen, setGen] = useState<Record<string, number>>({});
  const [history, setHistory] = useState<RecentItem[]>(recent);
  const [decided, setDecided] = useState(0);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [sheet, setSheet] = useState(false);
  // Skipped this visit, oldest skip first; they go to the back of the queue.
  const [skipped, setSkipped] = useState<string[]>([]);
  const inFlight = useRef(new Map<string, Promise<unknown>>());
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    setHistory((h) => [...h, ...recent.filter((r) => !h.some((x) => x.id === r.id))].slice(0, 10));
  }, [recent]);

  const refreshSoon = () => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => router.refresh(), 8000);
  };
  useEffect(() => () => clearTimeout(refreshTimer.current), []);

  const setShown = (id: string, show: boolean) => setHidden((s) => {
    const n = new Set(s);
    if (show) n.delete(id); else n.add(id);
    return n;
  });

  function onSubmit(e: FormEvent<HTMLDivElement>) {
    const form = e.target as HTMLFormElement;
    const btn = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (btn?.name !== "decision") return;
    e.preventDefault();
    const fd = new FormData(form);
    fd.set("decision", btn.value);
    const id = String(fd.get("id") ?? "");
    const item = items.find((i) => i.id === id);
    if (!id || !item) return;
    if (btn.value === "merge") return merge(item);
    const status: RecentItem["status"] = btn.value === "reject" ? "rejected" : "confirmed";

    setShown(id, false);
    setDecided((n) => n + 1);
    setHistory((h) => [{ id, merchant: item.merchant, amount: item.amount, status }, ...h.filter((x) => x.id !== id)].slice(0, 10));
    setToast({ key: Date.now(), text: `${status === "confirmed" ? "Accepted" : "Rejected"} · ${item.merchant}`, undoId: id });
    window.scrollTo({ top: 0, behavior: "smooth" });

    const p = reviewInline(fd).then((r) => {
      if (r.ok) return refreshSoon();
      setShown(id, true);
      setDecided((n) => Math.max(0, n - 1));
      setGen((g) => ({ ...g, [id]: (g[id] ?? 0) + 1 }));
      setHistory((h) => h.filter((x) => x.id !== id));
      setToast({ key: Date.now(), text: r.error, error: true });
    }).catch(reloadApp);
    inFlight.current.set(id, p);
  }

  function merge(item: QueueItem) {
    const id = item.id;
    setShown(id, false);
    setToast({ key: Date.now(), text: `Merged · ${item.merchant}` });
    window.scrollTo({ top: 0, behavior: "smooth" });
    const p = mergeInline(id).then((r) => {
      if (!r.ok) {
        setShown(id, true);
        setGen((g) => ({ ...g, [id]: (g[id] ?? 0) + 1 }));
        setToast({ key: Date.now(), text: r.error, error: true });
        return;
      }
      if (r.kept === id) {
        // This card is the one kept: it comes back as the single spend.
        setShown(id, true);
        setGen((g) => ({ ...g, [id]: (g[id] ?? 0) + 1 }));
        router.refresh();
        return;
      }
      setDecided((n) => n + 1);
      setHistory((h) => [{ id, merchant: item.merchant, amount: item.amount, status: "merged" as const }, ...h.filter((x) => x.id !== id)].slice(0, 10));
      setToast({ key: Date.now(), text: `Merged · ${item.merchant}`, undoId: id });
      refreshSoon();
    }).catch(reloadApp);
    inFlight.current.set(id, p);
  }

  function onClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!(e.target as HTMLElement).closest("[data-skip]")) return;
    const item = visibleNow()[0];
    if (!item) return;
    setSkipped((s) => [...s.filter((x) => x !== item.id), item.id]);
    setToast({ key: Date.now(), text: `Skipped · ${item.merchant}`, undoId: item.id, skip: true });
    window.scrollTo({ top: 0, behavior: "smooth" });
    skipInline(item.id, true).then((r) => { if (!r.ok) setToast({ key: Date.now(), text: r.error ?? "Couldn't skip.", error: true }); }).catch(reloadApp);
  }

  function unskip(id: string) {
    setSkipped((s) => s.filter((x) => x !== id));
    setGen((g) => ({ ...g, [id]: (g[id] ?? 0) + 1 }));
    setToast({ key: Date.now(), text: "Back" });
    window.scrollTo({ top: 0, behavior: "smooth" });
    skipInline(id, false).catch(reloadApp);
  }

  async function undo(id: string) {
    const entry = history.find((x) => x.id === id);
    const here = items.some((i) => i.id === id);
    setHistory((h) => h.filter((x) => x.id !== id));
    setSheet(false);
    if (here) {
      setGen((g) => ({ ...g, [id]: (g[id] ?? 0) + 1 }));
      setShown(id, true);
      setDecided((n) => Math.max(0, n - 1));
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    setToast({ key: Date.now(), text: `${entry?.merchant ?? "Spend"} is back` });
    await inFlight.current.get(id);
    const r = await undoInline(id).catch(() => { reloadApp(); return { ok: false, error: "Updating" }; });
    if (!r.ok) {
      if (here) setShown(id, false);
      setToast({ key: Date.now(), text: r.error ?? "Couldn't undo that one.", error: true });
      return;
    }
    if (here) refreshSoon();
    else router.refresh();
  }

  // Server order: not skipped (oldest first), then earlier skips. Skips made here go last.
  function visibleNow() {
    const shown = items.filter((i) => !hidden.has(i.id));
    const fresh = shown.filter((i) => !skipped.includes(i.id));
    const later = skipped.map((id) => shown.find((i) => i.id === id)).filter((i): i is QueueItem => !!i);
    return [...fresh, ...later];
  }
  const visible = visibleNow();
  const skippedCount = visible.filter((i) => i.skipped || skipped.includes(i.id)).length;
  const current = visible[0];
  const left = Math.max(visible.length, total - hidden.size);
  const progress = decided + left > 0 ? decided / (decided + left) : 1;

  return (
    <div className="focus">
      <header className="focus-head">
        <div>
          <h1>Review</h1>
          <div className="sub">{left ? `${left} left` : "Done"}{left && skippedCount ? ` · ${skippedCount} skipped` : ""}</div>
        </div>
        <div className="focus-tools">
          {action}
          {history.length > 0 && (
            <button type="button" className="btn icon plain undo-btn" onClick={() => setSheet(true)} aria-label={`Undo (${history.length} recent)`} aria-haspopup="dialog">
              <UndoIcon />
            </button>
          )}
        </div>
      </header>
      <div className="focus-progress" aria-hidden="true"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>

      <div onSubmit={onSubmit} onClick={onClick}>
        {current ? (
          <div id={`card-${current.id}`} key={`${current.id}:${gen[current.id] ?? 0}`} className="queue-item">
            <SwipeCard>{current.node}</SwipeCard>
          </div>
        ) : empty}
      </div>

      {toast && <QueueToast key={toast.key} t={toast} onUndo={(id) => (toast.skip ? unskip(id) : undo(id))} onDone={() => setToast(null)} />}

      {sheet && (
        <div className="sheet-backdrop" onClick={() => setSheet(false)}>
          <div className="sheet" role="dialog" aria-label="Recently reviewed" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grab" aria-hidden="true" />
            <div className="sheet-head">
              <strong>Recently reviewed</strong>
              <button type="button" className="btn plain" onClick={() => setSheet(false)}>Done</button>
            </div>
            <div className="list">
              {history.map((r) => (
                <div className="row" key={r.id}>
                  <div className="main">
                    <div className="title">{r.merchant}</div>
                    <div className="subtitle">
                      <span className={r.status === "confirmed" ? "good" : "bad"}>{r.status === "confirmed" ? "Accepted" : r.status === "merged" ? "Merged" : "Rejected"}</span> · {r.amount}
                    </div>
                  </div>
                  <button type="button" className="btn" onClick={() => undo(r.id)}>Undo</button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** A server call failed outright (usually the app was updated since this page opened): reload to get the new version. */
function reloadApp(e?: unknown) {
  console.error(e);
  window.location.reload();
}

function QueueToast({ t, onUndo, onDone }: { t: ToastState; onUndo: (id: string) => void; onDone: () => void }) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const timer = setTimeout(() => done.current(), t.undoId ? 6000 : 3000);
    return () => clearTimeout(timer);
  }, [t]);
  return (
    <div className={`toast focus-toast${t.error ? " error" : ""}`} role="status" aria-live="polite">
      <span className="toast-msg">{t.text}</span>
      {t.undoId && <button type="button" className="toast-undo" onClick={() => onUndo(t.undoId!)}>Undo</button>}
    </div>
  );
}
