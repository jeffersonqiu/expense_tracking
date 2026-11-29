"use client";

import { useRef, useState } from "react";
import { IconBriefcase, IconChart, IconHeart, IconHouse, IconPerson, IconPlane, IconWrench } from "./Icons";

const OPTIONS = [
  { value: "personal", label: "Personal", Icon: IconPerson },
  { value: "work", label: "Work", Icon: IconBriefcase },
  { value: "trip", label: "Trip", Icon: IconPlane },
  { value: "household", label: "Household", Icon: IconHouse },
  { value: "giving", label: "Giving", Icon: IconHeart },
  { value: "investment", label: "Invest", Icon: IconChart },
  { value: "adhoc", label: "Ad hoc", Icon: IconWrench },
] as const;

/**
 * All allocations visible at once (the choice that decides which budget a spend
 * lands in). Drives a hidden <select name="allocation"> so the form's conditional
 * rows (pot, giving, trip, category) keep reacting through CSS :has().
 */
export function AllocationPicker({ value, suggested }: { value: string; suggested?: string | null }) {
  const [v, setV] = useState(value);
  const sel = useRef<HTMLSelectElement>(null);
  const pick = (next: string) => {
    setV(next);
    if (sel.current) sel.current.value = next;
  };
  return (
    <div className="apick">
      <select ref={sel} name="allocation" defaultValue={value} className="apick-native" tabIndex={-1} aria-hidden="true">
        {OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <div className="apick-grid" role="radiogroup" aria-label="Allocation">
        {OPTIONS.map(({ value: val, label, Icon }) => (
          <button key={val} type="button" role="radio" aria-checked={v === val}
            className={`atile${v === val ? " on" : ""}`} onClick={() => pick(val)}>
            {val === suggested && <span className="atile-spark" aria-label="Suggested">✦</span>}
            <Icon />
            <span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
