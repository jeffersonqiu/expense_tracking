"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createTripInline } from "../actions";
import { DateRange } from "./DateRange";

/**
 * The card's trip picker. "New trip…" opens a sheet to create the trip; it is then
 * selected, and the spend is accepted as usual.
 */
export function TripSelect({ options, value, placeholder, near }: {
  options: { id: string; label: string }[]; value: string; placeholder: string; near?: string;
}) {
  const [opts, setOpts] = useState(options);
  const [current, setCurrent] = useState(value);
  const [open, setOpen] = useState(false);
  // Starts as Business when the card is on Work; always changeable.
  const [business, setBusiness] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  function onChange(v: string) {
    if (v !== "__new") { setCurrent(v); return; }
    const form = selectRef.current?.form;
    setBusiness((form?.elements.namedItem("allocation") as HTMLSelectElement | null)?.value === "work");
    setError(null);
    setOpen(true);
  }

  async function create() {
    const root = sheetRef.current;
    if (!root) return;
    const val = (n: string) => (root.querySelector(`[name="${n}"]`) as HTMLInputElement | null)?.value ?? "";
    setBusy(true); setError(null);
    const r = await createTripInline({ name: val("trip_name"), kind: val("trip_kind"), start: val("trip_start"), end: val("trip_end") })
      .catch(() => ({ ok: false as const, error: "Couldn't create the trip." }));
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setOpts((o) => [{ id: r.id, label: r.label }, ...o]);
    setCurrent(r.id);
    setOpen(false);
  }

  return (
    <>
      <select ref={selectRef} name="trip_id" value={current} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {opts.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        <option value="__new">New trip…</option>
      </select>
      {open && createPortal(
        <div className="sheet-backdrop" onClick={() => setOpen(false)}>
          <div className="sheet trip-sheet" role="dialog" aria-label="New trip" ref={sheetRef} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grab" aria-hidden="true" />
            <div className="sheet-head">
              <button type="button" className="btn plain" onClick={() => setOpen(false)}>Cancel</button>
              <strong>New trip</strong>
              <button type="button" className="btn plain sheet-done" onClick={create} disabled={busy}>{busy ? "Adding…" : "Add"}</button>
            </div>
            {error && <p className="sheet-error">{error}</p>}
            <div className="igroup">
              <label className="irow"><span className="irow-label">Name</span>
                <span className="irow-value"><input name="trip_name" maxLength={80} autoFocus aria-label="Trip name" /></span></label>
              <label className="irow"><span className="irow-label">Type</span>
                <span className="irow-value"><select name="trip_kind" defaultValue={business ? "business" : "personal"}>
                  <option value="personal">Personal</option><option value="business">Business</option>
                </select></span></label>
              <div className="irow-block"><DateRange startName="trip_start" endName="trip_end" near={near} /></div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
