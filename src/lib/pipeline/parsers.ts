import type { IncomingEmail, ParseResult, Parser, ParsedTxn } from "./types";
import { isWiseTopUpEmail } from "./wise";
import { compactBody, currencyFromSymbol, flatten, fromDomain, isPaymentRequest, parseAmountFor, parseSgtDate, plausibleAmount } from "./text";

const ok = (parser: string, txns: ParsedTxn[]): ParseResult => ({ type: "transaction", parser, txns });
const ignore = (parser: string, reason: string): ParseResult => ({ type: "ignored", parser, reason });

function money(currency: string | null | undefined, raw: string | undefined) {
  const amount = raw ? parseAmountFor(raw, currency) : Number.NaN;
  // A misread amount (e.g. "Rp59.400" read as 59.40) is not a believable price: refuse it.
  if (!currency || Number.isNaN(amount) || !plausibleAmount(amount, currency)) return null;
  return { currency, amount };
}

/**
 * Paying a credit card: UOB Cards, "HSBC CC", "CIMB CC", Citibank (its card accounts),
 * Amex, "... Credit Card". Bills to utilities etc. stay as spending.
 */
export function isCardPayee(payee: string): boolean {
  return /\b(cc|credit ?cards?|cards|card|citi(bank)?|amex|american express|diners)\b/i.test(payee);
}

// ---------------------------------------------------------------------------
// UOB (unialerts@uobgroup.com)
// ---------------------------------------------------------------------------
export const uob: Parser = {
  id: "uob",
  matches: (e) => fromDomain(e.from, "uobgroup.com"),
  parse(e) {
    const t = flatten(e.text);

    let m = /You made a PayNow transfer of ([A-Z]{3}) ([\d,]+\.\d{2}) to (.+?) \((Mobile|UEN|NRIC|VPA|Account)[^)]*\) on your a\/c ending (\d{4}) at (\d{1,2}:\d{2}\s?[AP]M) SGT, (\d{1,2} [A-Za-z]{3} \d{2,4})/.exec(t);
    if (m) {
      const mo = money(m[1], m[2]);
      if (!mo) return ignore("uob", "unreadable amount");
      return ok("uob", [{
        ...mo,
        occurredAt: parseSgtDate(m[7]!, m[6]) ?? e.date,
        kind: "spend",
        merchantRaw: m[3]!.trim(),
        counterpartyType: m[4] === "UEN" ? "business" : m[4] === "Mobile" || m[4] === "NRIC" ? "individual" : "unknown",
        paymentMethod: `UOB PayNow a/c ${m[5]}`,
        role: "rail",
      }]);
    }

    if (/Your PayNow transfer to .+ on .+ is successful/.test(t)) {
      return ignore("uob", "PayNow success confirmation (amount comes in a separate alert)");
    }
    // A released hold: "A transaction of 2480000.00 IDR made with your UOB card ending 9742 on
    // 16 Nov 26, 10:47PM at Grab* A-XXXX has been reversed." It cancels the original charge.
    m = /A transaction of ([\d,.]+) ([A-Z]{3}) made with your UOB card ending (\d{4}) on (\d{1,2} [A-Za-z]{3} \d{2,4}), (\d{1,2}:\d{2}\s?[AP]M) at (.+?) has been reversed/i.exec(t);
    if (m) {
      const mo = money(m[2], m[1]);
      if (!mo) return ignore("uob", "reversal without amount");
      return ok("uob", [{
        ...mo,
        occurredAt: parseSgtDate(m[4]!, m[5]) ?? e.date,
        kind: "reversal",
        merchantRaw: m[6]!.trim(),
        counterpartyType: "business",
        paymentMethod: `UOB card ${m[3]}`,
        role: "rail",
      }]);
    }
    if (/has been reversed/.test(t)) return ignore("uob", "card hold reversed");

    m = /A refund of ([A-Z]{3}) ?([\d,]+\.\d{2}) from (.+?) has been made to your UOB card ending (\d{4}) on (\d{1,2} [A-Za-z]{3} \d{4})/.exec(t);
    if (m) {
      const mo = money(m[1], m[2]);
      if (!mo) return ignore("uob", "unreadable amount");
      return ok("uob", [{
        ...mo,
        occurredAt: parseSgtDate(m[5]!) ?? e.date,
        kind: "refund",
        merchantRaw: m[3]!.trim(),
        counterpartyType: "business",
        paymentMethod: `UOB card ${m[4]}`,
        role: "rail",
      }]);
    }

    m = /A transaction of ([A-Z]{3}) ?([\d,]+\.\d{2}) was made with your UOB Card ending (\d{4}) on (\d{2}\/\d{2}\/\d{2,4}) at (.+?)\. If unauthori[sz]ed/i.exec(t);
    if (m) {
      const mo = money(m[1], m[2]);
      if (!mo) return ignore("uob", "unreadable amount");
      return ok("uob", [{
        ...mo,
        occurredAt: sameDayOrEmail(parseSgtDate(m[4]!), e.date),
        kind: "spend",
        merchantRaw: m[5]!.trim(),
        counterpartyType: "business",
        paymentMethod: `UOB card ${m[3]}`,
        role: "rail",
      }]);
    }

    // Alternative wording: "A transaction of 10.60 SGD made with your UOB card ending 9742 on 15 Nov 26, 9:47AM at MERCHANT."
    m = /A transaction of ([\d,]+\.\d{2}) ([A-Z]{3}) made with your UOB card ending (\d{4}) on (\d{1,2} [A-Za-z]{3} \d{2,4}), (\d{1,2}:\d{2}\s?[AP]M) at (.+?)\.(?: |$)/i.exec(t);
    if (m) {
      const mo = money(m[2], m[1]);
      if (!mo) return ignore("uob", "unreadable amount");
      return ok("uob", [{
        ...mo,
        occurredAt: parseSgtDate(m[4]!, m[5]) ?? e.date,
        kind: "spend",
        merchantRaw: m[6]!.trim(),
        counterpartyType: "business",
        paymentMethod: `UOB card ${m[3]}`,
        role: "rail",
      }]);
    }

    // Bill payments: "You made/scheduled a bill payment(s) of SGD 2377.83 to UOB Cards on your
    // a/c ending 0856 at 1:13PM SGT, 28 Nov 26. Bill ref: ending 9742."
    m = /You made(?:\/scheduled)? a bill payment\(?s?\)? of ([A-Z]{3}) ?([\d,]+\.\d{2}) to (.+?) on your a\/c ending (\d{4}) at (\d{1,2}:\d{2}\s?[AP]M) SGT, (\d{1,2} [A-Za-z]{3} \d{2,4})\.(?:\s*Bill ref: ending (\w+))?/i.exec(t);
    if (m) {
      const mo = money(m[1], m[2]);
      if (!mo) return ignore("uob", "unreadable amount");
      const payee = m[3]!.trim();
      const card = isCardPayee(payee);
      return ok("uob", [{
        ...mo,
        occurredAt: parseSgtDate(m[6]!, m[5]) ?? e.date,
        kind: card ? "card_payment" : "spend",
        merchantRaw: card && m[7] ? `${payee} ••${m[7]}` : payee,
        counterpartyType: "business",
        paymentMethod: `UOB a/c ${m[4]}`,
        role: "rail",
        description: m[7] ? `Bill ref ending ${m[7]}` : undefined,
      }]);
    }

    // Funds transfers: "You made/scheduled a funds transfer(s) of SGD 760.70 to CITIBANK a/c ending 3064
    // from your a/c ending 0856 at 1:09PM SGT, 28 Nov 26." To a card account = card payment.
    m = /You made(?:\/scheduled)? a funds transfer\(?s?\)? of ([A-Z]{3}) ?([\d,]+\.\d{2}) to (.+?) a\/c ending (\w+) from your a\/c ending (\d{4}) at (\d{1,2}:\d{2}\s?[AP]M) SGT, (\d{1,2} [A-Za-z]{3} \d{2,4})/i.exec(t);
    if (m) {
      const mo = money(m[1], m[2]);
      if (!mo) return ignore("uob", "unreadable amount");
      const bank = m[3]!.trim();
      const card = isCardPayee(bank);
      return ok("uob", [{
        ...mo,
        occurredAt: parseSgtDate(m[7]!, m[6]) ?? e.date,
        kind: card ? "card_payment" : "transfer",
        merchantRaw: `${bank} ••${m[4]}`,
        counterpartyType: card ? "business" : "unknown",
        paymentMethod: `UOB a/c ${m[5]}`,
        role: "rail",
      }]);
    }
    if (/Your FAST funds transfer to .+ is successful/i.test(t)) {
      return ignore("uob", "transfer success confirmation (amount comes in a separate alert)");
    }

    if (/eStatement|eAdvice|statement is ready/i.test(t)) return ignore("uob", "statement notice");
    return { type: "unknown" };
  },
};

/** Card alerts carry only a date; keep the email's time when the dates agree. */
function sameDayOrEmail(parsed: string | null, emailDate: string): string {
  if (!parsed) return emailDate;
  const sgtDay = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3600e3).toISOString().slice(0, 10);
  return sgtDay(parsed) === sgtDay(emailDate) ? emailDate : parsed;
}

// ---------------------------------------------------------------------------
// OCBC (notifications@ocbc.com) – Google Pay / PayNow transfers
// ---------------------------------------------------------------------------
export const ocbc: Parser = {
  id: "ocbc",
  matches: (e) => fromDomain(e.from, "ocbc.com"),
  parse(e) {
    const t = flatten(e.text);
    const m = /([A-Z]{3}) ?([\d,]+\.\d{2}) was sent to (.+?) using (his\/her mobile number|.+?) .*?from the account you linked to Google Pay/.exec(t);
    if (m) {
      const mo = money(m[1], m[2]);
      if (!mo) return ignore("ocbc", "unreadable amount");
      const d = /Date of transfer: (\d{1,2}-[A-Za-z]{3}-\d{4})/.exec(t);
      const tm = /Time of transfer: (\d{1,2}:\d{2}\s?[AP]M)/.exec(t);
      return ok("ocbc", [{
        ...mo,
        occurredAt: (d && parseSgtDate(d[1]!, tm?.[1])) ?? e.date,
        kind: "spend",
        merchantRaw: m[3]!.trim(),
        counterpartyType: m[4]!.includes("mobile") ? "individual" : "unknown",
        paymentMethod: "OCBC Google Pay",
        role: "rail",
      }]);
    }
    // "We have processed your funds transfer request": | Amount | : | SGD 204.88 | ... | To account | : | Jeff's UOB One (-380856) at UNITED OVERSEAS BANK LTD |
    if (/funds transfer request|following transfer/i.test(e.subject + " " + t)) {
      const rows = t.replace(/\s*\|\s*/g, " | ");
      const amt = /Amount \| : \| ([A-Z]{3}) ([\d,]+\.\d{2})/.exec(rows);
      const to = /To account \| : \| (.+?) \|/.exec(rows)?.[1]?.trim();
      const from = /From your account \| : \| (.+?) \|/.exec(rows)?.[1]?.trim();
      const d = /Date of Transfer \| : \| (\d{1,2} [A-Za-z]{3} \d{4})/.exec(rows)?.[1];
      const tm = /Time of Transfer \| : \| (\d{1,2})\.(\d{2}) ([AP]M)/.exec(rows);
      const mo = amt ? money(amt[1], amt[2]) : null;
      if (!mo || !to) return ignore("ocbc", "transfer notice without amount");
      // Sent to a person or business by name = a payment to review; to an account (yours or not) = a transfer.
      return ok("ocbc", [{
        ...mo,
        occurredAt: (d && parseSgtDate(d, tm ? `${tm[1]}:${tm[2]} ${tm[3]}` : undefined)) ?? e.date,
        kind: "transfer",
        merchantRaw: to.replace(/\s*\(-?\d+\)/, "").slice(0, 120),
        counterpartyType: "unknown",
        paymentMethod: from ? from.replace(/\s*Account\s*/i, " ").replace(/\s*\(-?\d*(\d{4})\)/, " ••$1").replace(/\s+/g, " ").trim() : "OCBC transfer",
        role: "rail",
      }]);
    }
    if (/e-Statement|eStatement|statement/i.test(t + " " + e.subject)) return ignore("ocbc", "statement notice");
    return { type: "unknown" };
  },
};

// ---------------------------------------------------------------------------
// TADA ride receipts (hailing@tada.global)
// ---------------------------------------------------------------------------
export const tada: Parser = {
  id: "tada",
  matches: (e) => fromDomain(e.from, "tada.global"),
  parse(e) {
    const t = flatten(e.text);
    const m = /Total Fee Charged\s*\*?([\d,]+\.\d{2}) ([A-Z]{3})/.exec(t);
    if (!m) return /receipt/i.test(e.subject) ? ignore("tada", "receipt without total") : { type: "unknown" };
    const mo = money(m[2], m[1]);
    if (!mo) return ignore("tada", "unreadable amount");
    const d = /Pick-up Date and Time \| (\d{2}-\d{2}-\d{4}) (\d{2}:\d{2})/.exec(t);
    const pm = /Payment Method \| ([^|]+?) \|/.exec(t);
    return ok("tada", [{
      ...mo,
      occurredAt: (d && parseSgtDate(d[1]!, d[2])) ?? e.date,
      kind: "spend",
      merchantRaw: "TADA",
      counterpartyType: "business",
      paymentMethod: pm ? `TADA ${pm[1]!.trim()}` : undefined,
      role: "receipt",
      categoryHint: "Transport",
    }]);
  },
};

// ---------------------------------------------------------------------------
// Grab e-receipts (no-reply@grab.com)
// ---------------------------------------------------------------------------
export const grab: Parser = {
  id: "grab",
  matches: (e) => fromDomain(e.from, "grab.com"),
  parse(e) {
    if (!/receipt/i.test(e.subject)) return ignore("grab", "not a receipt");
    const t = flatten(e.text);
    // Amount as written, any convention: "S$12.30", "RM8.50", "Rp59.400" (dots = thousands).
    const m = /Total Paid \|? ?(S\$|RM|Rp|\$)\s?(\d[\d.,]*\d)/.exec(t) ?? /Total\s*\|?\s*(S\$|RM|Rp|\$)\s?(\d[\d.,]*\d)/.exec(t);
    if (!m) return ignore("grab", "receipt without total");
    const mo = money(currencyFromSymbol(m[1]!), m[2]);
    if (!mo) return ignore("grab", "unreadable amount");
    const isRide = /Car or taxi|Hope you enjoyed your ride|Picked up on/i.test(t);
    const isFood = /GrabFood|food order|Order Summary|restaurant/i.test(t);
    const card = /Paid by \|[\s|]*(\d{4}) \|/.exec(t);
    return ok("grab", [{
      ...mo,
      occurredAt: e.date,
      kind: "spend",
      merchantRaw: isRide ? "Grab (ride)" : isFood ? "GrabFood" : "Grab",
      counterpartyType: "business",
      paymentMethod: card ? `card ${card[1]}` : undefined,
      role: "receipt",
      categoryHint: isRide ? "Transport" : isFood ? "Food" : undefined,
    }]);
  },
};

// ---------------------------------------------------------------------------
// Shopee (info@mail.shopee.sg)
// ---------------------------------------------------------------------------
export const shopee: Parser = {
  id: "shopee",
  matches: (e) => fromDomain(e.from, "shopee.sg"),
  parse(e) {
    if (!/payment has been confirmed/i.test(e.subject)) return ignore("shopee", "order status update");
    const t = flatten(e.text);
    const m = /Amount Paid: \| (S\$)\s?([\d,]+\.\d{2})/.exec(t) ?? /Total Payment: \| (S\$)\s?([\d,]+\.\d{2})/.exec(t);
    if (!m) return ignore("shopee", "payment email without amount");
    const mo = money(currencyFromSymbol(m[1]!), m[2]);
    if (!mo) return ignore("shopee", "unreadable amount");
    const seller = /Seller: \| (\S+)/.exec(t);
    const pm = /Payment Method: \| ([^|]+?) \|/.exec(t);
    const pd = /Payment Date: \| (\d{1,2} [A-Za-z]{3} \d{4}) (\d{2}:\d{2})/.exec(t);
    const item = /\| 1\. (.+?) \|/.exec(t);
    return ok("shopee", [{
      ...mo,
      occurredAt: (pd && parseSgtDate(pd[1]!, pd[2])) ?? e.date,
      kind: "spend",
      merchantRaw: seller ? `Shopee - ${seller[1]}` : "Shopee",
      counterpartyType: "business",
      paymentMethod: pm ? `Shopee ${pm[1]!.trim()}` : undefined,
      role: "receipt",
      categoryHint: "Shopping",
      description: item?.[1]?.slice(0, 120),
    }]);
  },
};

// ---------------------------------------------------------------------------
// Stripe receipts: from stripe.com, or a merchant's own address with a Stripe-hosted
// receipt ("Receipt from Nimbus Cloud Inc. $24.50 Paid on ... with - 1234 ... Powered by stripe").
// ---------------------------------------------------------------------------
const STRIPE_HOSTED = (t: string) => /Receipt from .+ Amount paid/.test(t) && /Powered by stripe|dashboard\.stripe\.com\/receipts/i.test(t);
export const stripe: Parser = {
  id: "stripe",
  matches: (e) => fromDomain(e.from, "stripe.com") || (!fromDomain(e.from, "link.com") && STRIPE_HOSTED(flatten(e.text))),
  parse(e) {
    const t = flatten(e.text);
    const merchant = /Receipt from (.+?) [^\d\s]{0,3}\s?[\d,]+\.\d{2} Paid on/.exec(t)?.[1] ?? /Receipt from (.+?) (?:Receipt )?#/.exec(t)?.[1]
      ?? /Your receipt from (.+?) #/i.exec(e.subject)?.[1] ?? /Your (.+?) receipt/.exec(e.subject)?.[1];
    const m = /Amount paid ([^\d\s]{1,3}|[A-Z]{3}\s)?\s?([\d,]+\.\d{2})/.exec(t);
    if (!m || !merchant) return { type: "unknown" };
    const mo = money(m[1] ? currencyFromSymbol(m[1]) : "USD", m[2]);
    if (!mo) return ignore("stripe", "unknown currency");
    const last4 = /Paid on .{0,40}? with (?:[A-Za-z ]+)?- (\d{4})\b/.exec(t)?.[1] ?? /(?:Visa|Mastercard|Amex|Card)\s*[•*]{2,4}\s?(\d{4})\b/i.exec(t)?.[1];
    const paymentMethod = last4 ? `Card ••${last4}` : undefined;
    return ok("stripe", [{
      ...mo,
      occurredAt: e.date,
      kind: /refund/i.test(e.subject) ? "refund" : "spend",
      merchantRaw: merchant.trim(),
      counterpartyType: "business",
      paymentMethod,
      role: "receipt",
    }]);
  },
};

// ---------------------------------------------------------------------------
// SIMBA mobile bills
// ---------------------------------------------------------------------------
export const simba: Parser = {
  id: "simba",
  matches: (e) => fromDomain(e.from, "simba.sg"),
  parse(e) {
    const t = flatten(e.text);
    const m = /Amount Paid: \| ([A-Z]{3}) ([\d,]+(?:\.\d{2})?)/.exec(t);
    if (!m) return ignore("simba", "no payment amount");
    const mo = money(m[1], m[2]);
    if (!mo) return ignore("simba", "unreadable amount");
    const d = /Payment Date: \| (\d{2}-\d{2}-\d{4})/.exec(t);
    return ok("simba", [{
      ...mo,
      occurredAt: sameDayOrEmail(d ? parseSgtDate(d[1]!) : null, e.date),
      kind: "spend",
      merchantRaw: "SIMBA Telecom",
      counterpartyType: "business",
      role: "receipt",
      categoryHint: "Bills",
    }]);
  },
};

// ---------------------------------------------------------------------------
// Coinhako crypto purchases → investment, not spending
// ---------------------------------------------------------------------------
export const coinhako: Parser = {
  id: "coinhako",
  matches: (e) => fromDomain(e.from, "coinhako.com"),
  parse(e) {
    const t = flatten(e.text);
    const buy = /successfully purchased ([\d.]+) ([A-Z]{2,6})/.exec(t);
    const paid = /YOU PAID .*?Amount: \| (S\$|US\$|\$)\s?([\d,]+(?:\.\d{1,2})?)/.exec(t);
    if (!buy || !paid) return ignore("coinhako", "not a purchase receipt");
    const mo = money(currencyFromSymbol(paid[1]!), paid[2]);
    if (!mo) return ignore("coinhako", "unreadable amount");
    return ok("coinhako", [{
      ...mo,
      occurredAt: e.date,
      kind: "investment",
      merchantRaw: "Coinhako",
      counterpartyType: "business",
      paymentMethod: "Coinhako Wallet",
      role: "receipt",
      categoryHint: "Invest",
      description: `Buy ${buy[1]} ${buy[2]}`,
    }]);
  },
};

// ---------------------------------------------------------------------------
// Wise (noreply@wise.com): "Transfer sent". The amount is what left your
// account (fee included), so the SGD total matches what you actually paid.
// ---------------------------------------------------------------------------
export const wise: Parser = {
  id: "wise",
  matches: (e) => fromDomain(e.from, "wise.com"),
  parse(e) {
    const body = flatten(compactBody(e.text));
    // Wise card: "You spent 85,000 IDR at Pitch."
    // Paid from a jar/group: "… using money from Trip Pot."
    const jar = /using money from (.+?)\.(?:\s|\||$)/.exec(body)?.[1]?.trim();
    const spent = /You spent ([\d][\d,.]*)\s*([A-Z]{3}) at (.+?)\.(?:\s|\||$)/.exec(body);
    if (spent) {
      const mo = money(spent[2], spent[1]);
      if (!mo) return ignore("wise", "unreadable amount");
      return ok("wise", [{
        ...mo, occurredAt: e.date, kind: "spend", merchantRaw: spent[3]!.trim(),
        counterpartyType: "business", paymentMethod: "Wise card", role: "rail",
        ...(jar ? { description: jar } : {}),
      }]);
    }
    // A shared jar's card spend by another member: "8.60 EUR spent at VyTA by Sam Lee."
    const by = /(?:^|[\s#|])([\d][\d,.]*)\s*([A-Z]{3}) spent at (.+?) by (.+?)\.(?:\s|\||$)/.exec(body);
    if (by) {
      const mo = money(by[2], by[1]);
      if (!mo) return ignore("wise", "unreadable amount");
      return ok("wise", [{
        ...mo, occurredAt: e.date, kind: "spend", merchantRaw: by[3]!.trim(),
        counterpartyType: "business", paymentMethod: "Wise card", role: "rail", description: [jar, `by ${by[4]!.trim()}`].filter(Boolean).join(" · "),
      }]);
    }
    // Topping up your own balance or a jar moves money, it isn't spending; the bank leg is a transfer.
    if (isWiseTopUpEmail(e.subject, body)) return ignore("wise", "balance top-up");
    if (/notifications (disabled|enabled)/i.test(e.subject)) return ignore("wise", "settings");
    if (/^you were added to|card was added to|added a new recipient/i.test(e.subject.trim())) return ignore("wise", "account update");
    if (!/^transfer sent/i.test(e.subject.trim())) {
      return /paused|cancel|refund|verify/i.test(e.subject) ? ignore("wise", "transfer status update") : { type: "unknown" };
    }
    const t = flatten(compactBody(e.text));
    // Headline, with or without a leading "#" (Gmail's plain text has none):
    // "50,000 IDR is now in Tania Devina's account." / "... is now in your account."
    const head = /(?:^|[\s#|])([\d][\d,.]*)\s*([A-Z]{3}) is now in (?:(.+?)['’]s|your) account/.exec(t);
    if (!head) return ignore("wise", "not a transfer receipt");
    // "Amount: 4.47 SGD": what left your account, fee included. Missing in some emails.
    const det = /Amount:?\s*([\d][\d,.]*)\s*([A-Z]{3})/.exec(t);
    const no = /Transfer Number:?\s*#?(\d{6,})/.exec(t)?.[1] ?? /#(\d{6,})/.exec(e.subject)?.[1];
    const recipient = head[3]?.trim();
    const received = `${head[1]} ${head[2]}`;
    // Without the paid amount, use what arrived; the bank top-up leg supplies the SGD later.
    const mo = (det ? money(det[2], det[1]) : null) ?? money(head[2], head[1]);
    if (!mo) return ignore("wise", "unreadable amount");
    const org = recipient && /\b(yayasan|foundation|fund|charity|church|temple|masjid|mosque|pt|ltd|inc|llc|gereja|panti)\b/i.test(recipient);
    return ok("wise", [{
      ...mo,
      occurredAt: e.date,
      kind: "spend",
      merchantRaw: recipient ? `Wise to ${recipient}` : "Wise to own account",
      counterpartyType: recipient ? (org ? "business" : "individual") : "unknown",
      paymentMethod: "Wise",
      role: "receipt",
      description: `Received ${received}${no ? ` · Wise #${no}` : ""}`,
    }]);
  },
};

// ---------------------------------------------------------------------------
// Citibank (alerts@citibank.com.sg)
//   "Credit Card Payment Received Alert … Citi Cash Back+ Card: Card Number : XXXX-XXXX-XXXX-3064
//    Transaction Date : 28/11/2026 Transaction Amount : SGD 760.70"
//   "there is a charge made on your Citi PremierMiles Card: Account Number : XXXX-…-8630
//    Transaction date : 28/11/26 Transaction time : 14:26:51 Transaction amount : IDR69000.00
//    Transaction details : HIJOO SALAD PANGLIMA P JAKARTA SLT IDN"
// ---------------------------------------------------------------------------
export const citi: Parser = {
  id: "citi",
  matches: (e) => fromDomain(e.from, "citibank.com.sg") || fromDomain(e.from, "citi.com"),
  parse(e) {
    const t = flatten(compactBody(e.text));
    const cardName = /on your (Citi [^:]+?Card)\s*:/i.exec(t)?.[1]?.trim() ?? "Citi card";
    const last4 = /(?:Card|Account) Number\s*:\s*X{4}-X{4}-X{4}-?\s*(\d{4})/i.exec(t)?.[1];
    const amt = /Transaction amount\s*:\s*([A-Z]{3})\s?([\d,]+(?:\.\d{1,2})?)/i.exec(t);
    const date = /Transaction date\s*:\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i.exec(t);
    const time = /Transaction time\s*:\s*(\d{1,2}:\d{2})(?::\d{2})?/i.exec(t)?.[1];
    const occurredAt = (() => {
      if (!date) return e.date;
      const y = date[3]!.length === 2 ? `20${date[3]}` : date[3]!;
      const iso = new Date(`${y}-${date[2]!.padStart(2, "0")}-${date[1]!.padStart(2, "0")}T${time ?? "12:00"}:00+08:00`);
      if (Number.isNaN(iso.getTime())) return e.date;
      // Same day as the email: keep the email's exact time when the alert has none.
      return time ? iso.toISOString() : sameDayOrEmail(iso.toISOString(), e.date);
    })();
    const method = `${cardName}${last4 ? ` ••${last4}` : ""}`;

    if (/payment received/i.test(e.subject + " " + t)) {
      const mo = amt ? money(amt[1], amt[2]) : null;
      if (!mo) return ignore("citi", "payment notice without an amount");
      return ok("citi", [{
        ...mo, occurredAt, kind: "card_payment", merchantRaw: method, counterpartyType: "business",
        paymentMethod: method, role: "receipt", description: "Card payment received",
      }]);
    }
    if (/charge made on your|Credit Card\/Ready Credit Transaction/i.test(e.subject + " " + t)) {
      const mo = amt ? money(amt[1], amt[2]) : null;
      const what = /Transaction details\s*:\s*(.+?)(?:\s+Thank you|\s+Citibank Online|$)/i.exec(t)?.[1]?.trim();
      if (!mo || !what) return ignore("citi", "card alert without amount or merchant");
      return ok("citi", [{
        ...mo, occurredAt, kind: "spend", merchantRaw: what, counterpartyType: "business", paymentMethod: method, role: "rail",
      }]);
    }
    return ignore("citi", "account notice");
  },
};

// ---------------------------------------------------------------------------
// Xero (messaging-service@post.xero.com), sent for the business that bills you:
//   "Invoice INV-1 from ACME PTE. LTD. for You" -> a request to pay, not spend;
//   "Receipt for You for SGD 4,190.25 from ACME PTE. LTD." -> the payment, confirmed.
// ---------------------------------------------------------------------------
export const xero: Parser = {
  id: "xero",
  matches: (e) => fromDomain(e.from, "post.xero.com"),
  parse(e) {
    const r = /^Receipt for .+? for ([A-Z]{3}) ([\d,]+(?:\.\d{1,2})?) from (.+?)\.?\s*$/i.exec(e.subject.trim());
    if (r) {
      const mo = money(r[1], r[2]);
      if (!mo) return ignore("xero", "unreadable amount");
      return ok("xero", [{ ...mo, occurredAt: e.date, kind: "spend", merchantRaw: r[3]!, counterpartyType: "business", role: "receipt" }]);
    }
    if (isPaymentRequest(e)) return ignore("xero", "payment request");
    return { type: "unknown" };
  },
};

// ---------------------------------------------------------------------------
// HSBC card alerts (HSBC.Bank.Singapore.Limited@notification.hsbc.com.hk), a table:
//   "Card Number | XXXX-XXXX-XXXX-1234 | Transaction Date | 13/DEC/2026 | Transaction Time | 14:44:57 |
//    Transaction Amount | USD24.50 | Description | NIMBUS |"
// ---------------------------------------------------------------------------
export const hsbc: Parser = {
  id: "hsbc",
  matches: (e) => ["hsbc.com.hk", "hsbc.com.sg", "hsbc.com"].some((d) => fromDomain(e.from, d)),
  parse(e) {
    const t = flatten(compactBody(e.text));
    const amt = /Transaction Amount\s*\|?\s*([A-Z]{3})\s?([\d,]+(?:\.\d{1,2})?)/i.exec(t);
    // "LINK.COM* QUILLAI," -> "QUILLAI": the shop, not the wallet it was paid through.
    const what = /Description\s*\|\s*(.+?)\s*\|/i.exec(t)?.[1]?.replace(/[,\s]+$/, "").replace(/^(LINK\.COM|PAYPAL|GOOGLE|APPLE\.COM\/BILL)\s*\*\s*(?=\S)/i, "");
    if (!amt || !what || !/transaction made on your HSBC credit card/i.test(t)) return { type: "unknown" };
    const mo = money(amt[1], amt[2]);
    if (!mo) return ignore("hsbc", "unreadable amount");
    const last4 = /Card Number\s*\|?\s*X{4}-X{4}-X{4}-(\d{4})/i.exec(t)?.[1];
    const date = /Transaction Date\s*\|?\s*(\d{1,2})\/([A-Za-z]{3})\/(\d{4})/i.exec(t);
    const time = /Transaction Time\s*\|?\s*(\d{1,2}:\d{2})(?::\d{2})?/i.exec(t)?.[1];
    const occurredAt = (date && parseSgtDate(`${date[1]} ${date[2]} ${date[3]}`, time)) || e.date;
    return ok("hsbc", [{
      ...mo, occurredAt, kind: "spend", merchantRaw: what, counterpartyType: "business",
      paymentMethod: `HSBC card${last4 ? ` ••${last4}` : ""}`, role: "rail",
    }]);
  },
};

// ---------------------------------------------------------------------------
// Link (notifications@link.com) monthly activity summary: one line per past spend
//   "Grok xAI Nov 11" / "Rp294,500.00", "Anthropic Renewed Nov 25" / "S$30.00"
// ---------------------------------------------------------------------------
const MON = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec";
/**
 * A single Link receipt ("Your QuillAI, Inc receipt"): "QuillAI, Inc / $20.00 /
 * Charged S$26.84 using 1 USD = 1.3420 SGD ... Payment method Visa •••• 1234".
 * What the card was charged is recorded, so it matches the bank's alert.
 */
function linkReceipt(e: IncomingEmail): ParseResult {
  const merchant = /^Your (.+?) receipt$/i.exec(e.subject.trim())?.[1];
  const t = flatten(e.text);
  const listed = /(?:^|\s)(Rp|S\$|US\$|A\$|RM|\$|€|£|¥)\s?([\d,]+(?:\.\d{2})?)\s/.exec(t);
  if (!merchant || !listed) return { type: "unknown" };
  const charged = /Charged (Rp|S\$|US\$|A\$|RM|\$|€|£|¥)\s?([\d,]+(?:\.\d{2})?)/.exec(t);
  const pick = charged ?? listed;
  const mo = money(currencyFromSymbol(pick[1]!), pick[2]);
  if (!mo) return ignore("link", "unreadable amount");
  const last4 = /Payment method\s+\S+\s*[•*]{2,4}\s?(\d{4})\b/i.exec(t)?.[1];
  return ok("link", [{
    ...mo,
    occurredAt: e.date,
    kind: /refund/i.test(e.subject) ? "refund" : "spend",
    merchantRaw: merchant,
    counterpartyType: "business",
    paymentMethod: last4 ? `Card ••${last4}` : undefined,
    role: "receipt",
    description: charged ? `${listed[1]}${listed[2]}` : undefined,
  }]);
}
export const link: Parser = {
  id: "link",
  matches: (e) => fromDomain(e.from, "link.com"),
  parse(e) {
    if (!/transaction summary/i.test(e.subject) && !/^\s*(\S.*\n)?\s*Your \w+ activity/i.test(e.text.slice(0, 300))) return linkReceipt(e);
    const lines = e.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const sent = new Date(e.date);
    const txns: ParsedTxn[] = [];
    for (let i = 0; i < lines.length - 1; i++) {
      const head = new RegExp(`^(.+?)\\s+(?:(Renewed|Refunded|Paid|Purchased)\\s+)?(${MON})\\w*\\s+(\\d{1,2})$`, "i").exec(lines[i]!);
      const amt = /^(-)?\s?(Rp|S\$|US\$|A\$|RM|\$|€|£|¥|[A-Z]{3}\s?)\s?([\d.,]+)$/.exec(lines[i + 1]!);
      if (!head || !amt) continue;
      const mo = money(currencyFromSymbol(amt[2]!.trim()), amt[3]);
      if (!mo) continue;
      const month = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(head[3]!.slice(0, 3).toLowerCase()) / 3;
      const year = sent.getUTCFullYear() - (month > sent.getUTCMonth() ? 1 : 0);
      txns.push({
        ...mo,
        occurredAt: new Date(Date.UTC(year, month, Number(head[4]), 4)).toISOString(), // noon in Singapore
        kind: /refund/i.test(head[2] ?? "") || amt[1] ? "refund" : "spend",
        merchantRaw: head[1]!,
        counterpartyType: "business",
        role: "receipt",
        summary: true,
      });
      i++;
    }
    return txns.length ? ok("link", txns) : ignore("link", "no spends listed");
  },
};


// ---------------------------------------------------------------------------
// BCA / myBCA (bca@bca.co.id, "Internet Transaction Journal"). A table of
// "Label : value" rows: QRIS payments, transfers to BCA accounts, interbank transfers.
// Times are WIB (UTC+7). Unknown transaction types fall through to the AI reader.
// ---------------------------------------------------------------------------
const BCA_LABELS = ["Status", "Transaction Date", "Transaction Type", "Transfer Type", "Payment to", "Merchant Location", "Acquirer",
  "Merchant PAN", "Terminal ID", "Source of Fund", "Source Currency", "Customer PAN", "Total Payment", "RRN", "Reference No.",
  "Beneficiary Account No.", "Beneficiary Account", "Transfer Currency", "Beneficiary Name", "Beneficiary Bank",
  "Save to Beneficiary List", "Transfer Amount", "Amount", "Fee", "Transfer Method", "Remarks", "Notes"];

/** Reads the journal's "Label : value" table, whatever the pipes and line breaks look like. */
export function bcaFields(text: string): Map<string, string> {
  const t = ` ${text.replace(/\r/g, "").replace(/\s*\n\s*/g, " | ")} `;
  const alt = BCA_LABELS.map((l) => l.replace(/[.()]/g, "\\$&")).join("|");
  // "| Label | : | value |" (pipe on both sides of the colon) or "Label: value |".
  const re = new RegExp(`(?<=^|\\||\\s)(${alt})\\s*(?:\\|\\s*:\\s*\\|?|:)[ \\t]*([^|]*)`, "gi");
  const out = new Map<string, string>();
  for (const m of t.matchAll(re)) {
    const key = BCA_LABELS.find((l) => l.toLowerCase() === m[1]!.toLowerCase())!;
    if (!out.has(key)) out.set(key, m[2]!.trim());
  }
  return out;
}

function wibDate(raw: string | undefined): string | null {
  const m = /^(\d{1,2}) ([A-Za-z]{3,9}) (\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec((raw ?? "").trim());
  if (!m) return null;
  const mon = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2]!.slice(0, 3).toLowerCase());
  if (mon < 0) return null;
  return new Date(Date.UTC(Number(m[3]), mon, Number(m[1]), Number(m[4]) - 7, Number(m[5]), Number(m[6] ?? 0))).toISOString();
}

function bcaMoney(raw: string | undefined) {
  const m = /^([A-Z]{3})\s*([\d.,]+)$/.exec((raw ?? "").trim());
  return m ? money(m[1], m[2]) : null;
}

export const bca: Parser = {
  id: "bca",
  matches: (e) => fromDomain(e.from, "bca.co.id") && /internet transaction journal/i.test(e.subject),
  parse(e) {
    const f = bcaFields(e.text);
    const status = f.get("Status");
    if (status && !/^(successful|berhasil|success)$/i.test(status)) return ignore("bca", `status: ${status}`);
    const occurredAt = wibDate(f.get("Transaction Date")) ?? e.date;
    const last2 = /(\d{2})\s*$/.exec(f.get("Source of Fund") ?? "")?.[1];
    const paymentMethod = last2 ? `BCA a/c ending ${last2}` : "BCA";

    if (/^qris/i.test(f.get("Transaction Type") ?? "")) {
      const mo = bcaMoney(f.get("Total Payment"));
      const to = f.get("Payment to");
      if (!mo || !to) return { type: "unknown" };
      const where = f.get("Merchant Location")?.split(",")[0]?.trim();
      return ok("bca", [{ ...mo, occurredAt, kind: "spend", merchantRaw: to, counterpartyType: "business",
        paymentMethod: `${paymentMethod} QRIS`, role: "rail", ...(where ? { description: where } : {}) }]);
    }

    const type = f.get("Transfer Type");
    if (type && /^transfer to /i.test(type)) {
      const mo = bcaMoney(f.get("Transfer Amount") ?? f.get("Amount"));
      const name = f.get("Beneficiary Name");
      if (!mo || !name) return { type: "unknown" };
      // A transfer to an account in your own name moves money; to anyone else it is spending
      // (it waits in Review: settle-ups, gifts and payments look alike).
      const holder = /^(?:hi|hello|halo|dear)\s+([^,\n]+),/im.exec(e.text.trim())?.[1]?.trim();
      const own = !!holder && holder.toLowerCase() === name.toLowerCase();
      const bank = f.get("Beneficiary Bank") ?? (/bca account/i.test(type) ? "BCA" : type.replace(/^transfer to /i, ""));
      const remarks = f.get("Remarks");
      const txns: ParsedTxn[] = [{ ...mo, occurredAt, kind: own ? "transfer" : "spend", merchantRaw: name,
        counterpartyType: own ? "unknown" : "individual", paymentMethod: `${paymentMethod} transfer`, role: "rail",
        description: [own ? `To own ${bank} account` : bank, remarks && remarks !== "-" ? remarks : null].filter(Boolean).join(" · ") }];
      const fee = bcaMoney(f.get("Fee"));
      if (fee) txns.push({ ...fee, occurredAt, kind: "spend", merchantRaw: "BCA transfer fee", counterpartyType: "business",
        paymentMethod: `${paymentMethod} transfer`, role: "rail" });
      return ok("bca", txns);
    }
    return { type: "unknown" };
  },
};

export const PARSERS: Parser[] = [uob, ocbc, tada, grab, shopee, stripe, simba, coinhako, wise, citi, hsbc, xero, link, bca];

export function runParsers(email: IncomingEmail): ParseResult {
  for (const p of PARSERS) {
    if (p.matches(email)) {
      const r = p.parse(email);
      if (r.type !== "unknown") return r;
      return { type: "unknown" };
    }
  }
  return { type: "unknown" };
}
