/** Helpers for reading amounts and dates out of email text. */

const SYMBOLS: Record<string, string> = {
  "S$": "SGD",
  SGD: "SGD",
  "US$": "USD",
  USD: "USD",
  $: "USD",
  Rp: "IDR",
  IDR: "IDR",
  "€": "EUR",
  EUR: "EUR",
  "£": "GBP",
  GBP: "GBP",
  RM: "MYR",
  MYR: "MYR",
  "¥": "JPY",
  JPY: "JPY",
  "A$": "AUD",
  AUD: "AUD",
};

export function currencyFromSymbol(sym: string): string | null {
  return SYMBOLS[sym.trim()] ?? null;
}

/** "1,234.50" -> 1234.5 ; returns NaN when not a number. */
export function parseAmount(raw: string): number {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return Number.NaN;
  return Math.round(Number(cleaned) * 100) / 100;
}

/** Collapse whitespace and table pipes so regexes work on flattened text. */
export function flatten(text: string): string {
  return text.replace(/ /g, " ").replace(/\s+/g, " ").trim();
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function monthNum(m: string): number | null {
  return MONTHS[m.slice(0, 3).toLowerCase()] ?? null;
}

function fullYear(y: string): number {
  const n = Number(y);
  return y.length === 2 ? 2000 + n : n;
}

function to24h(time: string): [number, number] | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?$/i.exec(time.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = m[3]?.toUpperCase();
  if (ap === "PM" && h < 12) h += 12;
  if (ap === "AM" && h === 12) h = 0;
  return [h, min];
}

/** Build an ISO timestamp for a Singapore local date/time (UTC+8). */
export function sgtIso(y: number, mo: number, d: number, h = 12, mi = 0): string | null {
  if (!y || !mo || !d || mo > 12 || d > 31) return null;
  const ms = Date.UTC(y, mo - 1, d, h - 8, mi);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/**
 * Parse common Singapore bank date formats as SGT:
 *  "15 Nov 26", "15 Nov 2026", "15-Nov-2026", "11 November 2026",
 *  "15-11-2026", "03/11/26" (day first). Optional time "9:12AM", "11:59 AM", "12:41:57".
 */
export function parseSgtDate(date: string, time?: string): string | null {
  const s = date.trim();
  let y = 0, mo = 0, d = 0;
  let m = /^(\d{1,2})[\s-]([A-Za-z]{3,9})[\s-](\d{2,4})$/.exec(s);
  if (m) {
    d = Number(m[1]);
    mo = monthNum(m[2]!) ?? 0;
    y = fullYear(m[3]!);
  } else if ((m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/.exec(s))) {
    d = Number(m[1]);
    mo = Number(m[2]);
    y = fullYear(m[3]!);
  } else if ((m = /^([A-Za-z]{3,9}) (\d{1,2}), (\d{4})$/.exec(s))) {
    mo = monthNum(m[1]!) ?? 0;
    d = Number(m[2]);
    y = Number(m[3]);
  } else {
    return null;
  }
  const hm = time ? to24h(time) : null;
  return sgtIso(y, mo, d, hm?.[0] ?? 12, hm?.[1] ?? 0);
}

export function senderAddress(from: string): string {
  const m = /<([^>]+)>/.exec(from);
  return (m ? m[1]! : from).trim().toLowerCase();
}

export function senderDomain(from: string): string {
  const addr = senderAddress(from);
  return addr.slice(addr.indexOf("@") + 1);
}

/** True when the sender's domain is `domain` or a subdomain of it. */
export function fromDomain(from: string, domain: string): boolean {
  const d = senderDomain(from);
  return d === domain || d.endsWith("." + domain);
}

// Banks whose emails say how money moved (card alerts, transfers), not what was bought.
const BANKS = ["hsbc.com.hk", "hsbc.com.sg", "hsbc.com", "dbs.com", "dbs.com.sg", "ocbc.com", "uobgroup.com", "citibank.com.sg", "citi.com",
  "sc.com", "maybank.com.sg", "maybank.com", "americanexpress.com", "aexp.com", "trustbank.sg", "cimb.com.sg", "cimb.com",
  "bca.co.id", "klikbca.com"];
export function isBankSender(from: string): boolean {
  return BANKS.some((d) => fromDomain(from, d));
}

/**
 * An invoice or payment request: money asked for, not yet paid ("The amount outstanding of
 * SGD 4,190.25 is due on 25 November"). The payment shows up later as its own email.
 * Bills are left out: a bill email can be the only record of a GIRO payment.
 */
export function isPaymentRequest(e: { subject: string; text: string }): boolean {
  const t = flatten(e.subject + " " + e.text.slice(0, 4000));
  if (!/\b(invoice|payment request|request for payment|request to pay)\b/i.test(e.subject)) return false;
  if (/\b(receipt for your payment|payment (?:received|successful|confirmed)|thank you for your payment|received your payment|has been paid|amount paid|paid on|paid in full)\b/i.test(t)) return false;
  return /\b(amount outstanding|outstanding of|amount due|balance due|is due on|due date|due \d{1,2} \w{3}|payment due|pay (?:now|online)|view (?:full )?invoice and pay)\b/i.test(t);
}

/** Any money-looking token, e.g. "S$12.30", "SGD 5", "13.50 SGD", "Rp294,500.00". */
export const MONEY_RE =
  /(?:\b(?:SGD|USD|IDR|EUR|GBP|MYR|JPY|AUD)\s?\d[\d,]*(?:\.\d{1,2})?\b|(?:S\$|US\$|A\$|Rp|RM|€|£|¥|\$)\s?\d[\d,]*(?:\.\d{1,2})?|\b\d[\d,]*\.\d{2}\s?(?:SGD|USD|IDR|EUR|GBP|MYR)\b)/;

/** Does the amount appear verbatim in the text (guards against invented numbers)? */
export function amountAppearsIn(text: string, amount: number): boolean {
  const variants = new Set<string>();
  const fixed = amount.toFixed(2);
  variants.add(fixed);
  variants.add(Number(fixed).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  if (Number.isInteger(amount)) {
    variants.add(String(amount));
    variants.add(amount.toLocaleString("en-US"));
    // Indonesian style, dot as thousands: "Rp 123.400" (IDR has no cents).
    if (amount >= 1000) variants.add(amount.toLocaleString("de-DE"));
  }
  const flat = text.replace(/\s+/g, " ");
  for (const v of variants) {
    const re = new RegExp(`(^|[^\\d.,])${v.replace(/[.,]/g, (c) => "\\" + c)}(?![\\d]|[.,]\\d)`);
    if (re.test(flat)) return true;
  }
  return false;
}

/**
 * Email body for the AI: drop invisible characters, empty table cells and blank
 * runs (Wise and bank emails pad the top with hundreds of them), so the real
 * content fits in what the model reads.
 */
export function compactBody(text: string): string {
  return text
    .replace(/[​-‍⁠﻿͏­᠎]/g, "")
    .replace(/ /g, " ")
    .replace(/^[\s|]*$/gm, "")        // lines that are only pipes/spaces
    .replace(/\|\s*\|/g, "|")          // empty table cells
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/**
 * The amount an email labels as the payment, without AI: "Amount : SGD 204.88",
 * "Transaction Amount : SGD 760.70", "Total S$12.30", "You paid $8.40".
 * Labels are tried most-specific first; null when nothing is labelled.
 */
export function labelledAmount(text: string): { amount: number; currency: string } | null {
  const t = compactBody(text).replace(/\s*\|\s*/g, " ").replace(/\s+/g, " ");
  const LABELS = ["transaction amount", "total amount", "total paid", "amount paid", "grand total", "total charged", "you paid", "amount", "total", "charged"];
  const money = "(?:([A-Z]{3})\\s?|(S\\$|US\\$|\\$|Rp|RM)\\s?)(\\d(?:[\\d.,]*\\d)?)";
  for (const label of LABELS) {
    const re = new RegExp(`\\b${label}\\b\\s*(?:of\\s*)?[:=]?\\s*${money}`, "i");
    const m = re.exec(t);
    if (!m) continue;
    const currency = m[1]?.toUpperCase() ?? (m[2] ? currencyFromSymbol(m[2]) : null);
    if (!currency || !/^[A-Z]{3}$/.test(currency)) continue;
    const amount = parseAmountFor(m[3]!, currency);
    if (Number.isFinite(amount) && plausibleAmount(amount, currency)) return { amount, currency };
  }
  return null;
}

/** "Citibank Singapore <alerts@citibank.com.sg>" -> "Citibank Singapore"; "notifications@ocbc.com" -> "ocbc". */
export function senderName(from: string): string {
  const display = /^\s*"?([^"<]+?)"?\s*</.exec(from)?.[1]?.trim();
  if (display && !display.includes("@")) return display;
  const domain = /@([^>\s]+)/.exec(from)?.[1] ?? from;
  return domain.replace(/^(mail|email|alerts?|notifications?|noreply)\./i, "").split(".")[0] ?? from;
}

/** Currencies written without cents: "Rp59.400" is fifty-nine thousand four hundred. */
export const ZERO_DECIMAL = new Set(["IDR", "JPY", "KRW", "VND", "CLP", "ISK", "HUF", "TWD", "UGX", "PYG"]);

/** Smallest believable purchase per currency (base units); below this the amount was misread. */
const MIN_PLAUSIBLE: Record<string, number> = { IDR: 1000, VND: 1000, KRW: 100, JPY: 10 };
export function plausibleAmount(amount: number, currency: string): boolean {
  return amount > 0 && amount >= (MIN_PLAUSIBLE[currency] ?? 0.01);
}

/**
 * Amount as written in the email, respecting the currency's convention:
 *   "59.400" IDR -> 59400 (dot = thousands), "1.234.567" -> 1234567,
 *   "1.234,56" EUR -> 1234.56 (comma = decimal), "1,234.50" SGD -> 1234.5.
 */
export function parseAmountFor(raw: string, currency: string | null | undefined): number {
  const s = raw.replace(/\s/g, "");
  if (!/^\d[\d.,]*$/.test(s)) return Number.NaN;
  const cur = (currency ?? "").toUpperCase();
  if (/^\d{1,3}(\.\d{3})+$/.test(s) && (ZERO_DECIMAL.has(cur) || (s.match(/\./g)?.length ?? 0) > 1)) {
    return Number(s.replace(/\./g, ""));
  }
  if (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(s)) return Math.round(Number(s.replace(/\./g, "").replace(",", ".")) * 100) / 100;
  if (ZERO_DECIMAL.has(cur) && /^\d{1,3}(,\d{3})+$/.test(s)) return Number(s.replace(/,/g, ""));
  return parseAmount(s);
}

/** Places that take a deposit hold before the real bill: hotels, car rental. */
const HOLD_MERCHANT = /\b(hotel|hotels|resort|inn|suites?|raffles|ritz|carlton|marriott|hilton|hyatt|shangri|four seasons|mandarin oriental|sofitel|pullman|novotel|fairmont|westin|sheraton|st regis|intercontinental|kempinski|accor|hertz|avis|europcar|sixt|budget rent|car rental|rent a car)\b|-HO\b/i;

/**
 * A round, large charge at a hotel or car-rental desk is almost always a deposit hold,
 * e.g. "RAFFLES JAKARTA-HO … IDR 20,000,000.00" at check-in. The final bill comes later.
 */
export function looksLikeHold(merchant: string, amount: number, currency: string, category?: string | null): boolean {
  if (!(HOLD_MERCHANT.test(merchant) || category === "Hotels")) return false;
  const zero = ZERO_DECIMAL.has(currency);
  const unit = zero ? 100_000 : 50;
  const min = zero ? 500_000 : 100;
  return amount >= min && Math.abs(amount / unit - Math.round(amount / unit)) < 1e-9;
}
