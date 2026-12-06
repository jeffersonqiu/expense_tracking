"use client";

import { useState } from "react";
import { createTripInline } from "../actions";

/** Creates the trip from the card's fields and selects it, so the spend can then be accepted. */
export function NewTripButton({ business }: { business?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.MouseEvent<HTMLButtonElement>) {
    const form = e.currentTarget.closest("form");
    if (!form) return;
    const val = (n: string) => (form.elements.namedItem(n) as HTMLInputElement | null)?.value ?? "";
    const alloc = val("allocation");
    setBusy(true); setError(null);
    const r = await createTripInline({
      name: val("new_trip_name"),
      kind: alloc === "work" || business ? "business" : val("new_trip_kind"),
      start: val("new_trip_start"), end: val("new_trip_end"),
    }).catch(() => ({ ok: false as const, error: "Couldn't create the trip." }));
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    const select = form.elements.namedItem("trip_id") as HTMLSelectElement | null;
    if (!select) return;
    const opt = new Option(r.label, r.id);
    select.insertBefore(opt, select.querySelector('option[value="__new"]'));
    select.value = r.id;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    const name = form.elements.namedItem("new_trip_name") as HTMLInputElement | null;
    if (name) name.value = "";
  }

  return (
    <div className="newtrip-actions">
      {error && <span className="newtrip-error">{error}</span>}
      <button type="button" className="btn primary newtrip-btn" onClick={create} disabled={busy}>{busy ? "Creating…" : "Create trip"}</button>
    </div>
  );
}
