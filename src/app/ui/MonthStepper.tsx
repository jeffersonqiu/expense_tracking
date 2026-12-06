import Link from "next/link";
import { shiftMonth } from "@/lib/server/context";
import { IconChevronLeft, IconChevronRight } from "./Icons";

export function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat("en-SG", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

/** `keepScroll` stays at the same place on the page when the month changes. */
/** `min`/`max` ("YYYY-MM") stop the arrows at the first and last month with data. */
export function MonthStepper({ ym, path, extra = "", keepScroll = false, className = "", min, max }: { ym: string; path: string; extra?: string; keepScroll?: boolean; className?: string; min?: string; max?: string }) {
  const prev = shiftMonth(ym, -1), next = shiftMonth(ym, 1);
  return (
    <div className={`stepper ${className}`.trim()}>
      {min && prev < min
        ? <span className="off" aria-hidden="true"><IconChevronLeft /></span>
        : <Link href={`${path}?m=${prev}${extra}`} scroll={!keepScroll} aria-label="Previous month"><IconChevronLeft /></Link>}
      <span className="label">{monthLabel(ym)}</span>
      {max && next > max
        ? <span className="off" aria-hidden="true"><IconChevronRight /></span>
        : <Link href={`${path}?m=${next}${extra}`} scroll={!keepScroll} aria-label="Next month"><IconChevronRight /></Link>}
    </div>
  );
}
