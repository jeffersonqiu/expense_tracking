import Link from "next/link";
import { shiftMonth } from "@/lib/server/context";
import { IconChevronLeft, IconChevronRight } from "./Icons";

export function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat("en-SG", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

/** `keepScroll` stays at the same place on the page when the month changes. */
export function MonthStepper({ ym, path, extra = "", keepScroll = false, className = "" }: { ym: string; path: string; extra?: string; keepScroll?: boolean; className?: string }) {
  return (
    <div className={`stepper ${className}`.trim()}>
      <Link href={`${path}?m=${shiftMonth(ym, -1)}${extra}`} scroll={!keepScroll} aria-label="Previous month"><IconChevronLeft /></Link>
      <span className="label">{monthLabel(ym)}</span>
      <Link href={`${path}?m=${shiftMonth(ym, 1)}${extra}`} scroll={!keepScroll} aria-label="Next month"><IconChevronRight /></Link>
    </div>
  );
}
