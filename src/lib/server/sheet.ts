import { spendValue } from "../format";

export interface SheetSource {
  occurred_at: string; merchant: string | null; amount: number | string; currency: string;
  base_amount: number | string | null; kind: string; categories: { name: string } | null;
}
export interface SheetRow { date: string; description: string; category: string; cost: number }

/** Rows for the sheet: Singapore date, merchant, category, cost in base currency (refunds negative). */
export function sheetRows(src: SheetSource[]): { rows: SheetRow[]; total: number; noBase: number } {
  const rows: SheetRow[] = [];
  let noBase = 0;
  for (const t of src) {
    if (t.base_amount == null) { noBase++; continue; }
    const cost = Math.round(spendValue(t.kind, Number(t.base_amount)) * 100) / 100;
    if (cost === 0) continue;
    rows.push({
      date: new Date(new Date(t.occurred_at).getTime() + 8 * 3600e3).toISOString().slice(0, 10),
      description: (t.merchant ?? "").slice(0, 100) || "Spend",
      category: t.categories?.name ?? "",
      cost,
    });
  }
  const total = Math.round(rows.reduce((s, r) => s + r.cost, 0) * 100) / 100;
  return { rows, total, noBase };
}
