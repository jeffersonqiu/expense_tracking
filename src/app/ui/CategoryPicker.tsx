"use client";

import { useState } from "react";

/**
 * Category on one line: the likeliest picks first (AI's pick marked ✦), swipe for
 * more, and a chevron that expands to every category. One hidden field holds the value.
 */
export function CategoryPicker({ name, categories, quick, value, suggested }: {
  name: string;
  categories: { id: string; name: string }[];
  quick: string[];
  value: string;
  suggested?: string | null;
}) {
  const [v, setV] = useState(value);
  const [open, setOpen] = useState(false);
  const byId = new Map(categories.map((c) => [c.id, c.name]));
  const first = [...new Set([...(v && byId.has(v) && !quick.includes(v) ? [v] : []), ...quick])].filter((id) => byId.has(id));
  const order = [...first, ...categories.map((c) => c.id).filter((id) => !first.includes(id))];
  const chip = (id: string) => (
    <button key={id} type="button" role="radio" aria-checked={v === id}
      className={`qchip${v === id ? " on" : ""}`} onClick={() => setV(v === id ? "" : id)}>
      {id === suggested && <span className="qchip-spark" aria-label="Suggested">✦</span>}
      {byId.get(id)}
    </button>
  );
  return (
    <div className={`qpick${open ? " open" : ""}`}>
      <input type="hidden" name={name} value={v} />
      <div className="qpick-line" role="radiogroup" aria-label="Category">
        {(open ? order : order).map(chip)}
      </div>
      <button type="button" className="qpick-toggle" aria-expanded={open} aria-label={open ? "Show fewer categories" : "Show all categories"}
        onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={open ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
        </svg>
      </button>
    </div>
  );
}
