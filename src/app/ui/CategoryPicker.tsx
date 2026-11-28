"use client";

import { useState } from "react";

/**
 * Category quick picks: the likeliest few as chips (AI's pick first, marked ✦),
 * and "More" opening the native menu for the rest. One hidden field holds the value.
 */
export function CategoryPicker({ name, categories, quick, value, suggested }: {
  name: string;
  categories: { id: string; name: string }[];
  quick: string[];
  value: string;
  suggested?: string | null;
}) {
  const [v, setV] = useState(value);
  const byId = new Map(categories.map((c) => [c.id, c.name]));
  // Keep a category picked from "More" visible as a chip.
  const chips = v && !quick.includes(v) && byId.has(v) ? [...quick.slice(0, 3), v] : quick;
  return (
    <div className="qpick">
      <input type="hidden" name={name} value={v} />
      <div className="qpick-chips" role="radiogroup" aria-label="Category">
        {chips.filter((id) => byId.has(id)).map((id) => (
          <button key={id} type="button" role="radio" aria-checked={v === id}
            className={`qchip${v === id ? " on" : ""}`} onClick={() => setV(v === id ? "" : id)}>
            {id === suggested && <span className="qchip-spark" aria-label="Suggested">✦</span>}
            {byId.get(id)}
          </button>
        ))}
        <label className="qchip more">
          More
          <select aria-label="All categories" value={v} onChange={(e) => setV(e.target.value)}>
            <option value="">None</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}
