/** Merchant normalisation + keyword category rules. */

/** Stable key for merchant memory: "Qashier-85 Jp Kr cui" -> "85 jp kr cui", "Grab* A-A3..." -> "grab". */
export function merchantKey(raw: string): string {
  let s = raw.toLowerCase().trim();
  s = s.replace(/^(qashier|sumup|fomo pay|fomopay|nets|paynow)[-\s]+/i, "");
  s = s.replace(/\*.*$/, ""); // "grab* a-xxxx" -> "grab"
  s = s.replace(/\b(pte\.?\s*ltd\.?|private limi\w*|sing(apore)?)\b/g, "");
  s = s.replace(/[^a-z0-9& ]+/g, " ").replace(/\s+/g, " ").trim();
  return s || raw.toLowerCase().trim();
}

// Payment processors that many shops use. A descriptor that names only the processor
// ("FOMO PAY PTE. LTD.", "STRIPE PAYMENTS SING") says nothing about the shop, so it is
// never learned from or matched to past decisions.
const PROCESSORS = new Set(["fomo pay", "fomopay", "stripe payments", "stripe", "hitpay", "2c2p", "adyen", "red dot payment", "ipay88", "xendit", "midtrans", "qashier", "sumup", "nets", "paypal"]);
const COMPANY = /\b(pte|ltd|private|limited|sing|singapore|sg|pl|co|inc)\b/g;
export function isPaymentProcessor(raw: string): boolean {
  const s = raw.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(COMPANY, " ").replace(/\s+/g, " ").trim();
  return PROCESSORS.has(s);
}

/** Friendly display name. */
export function displayMerchant(raw: string): string {
  const s = raw.replace(/^Qashier-/i, "").replace(/\s+/g, " ").trim();
  return s.length > 60 ? s.slice(0, 60) : s;
}

const RULES: Array<[RegExp, string]> = [
  [/\b(home|house|fire|homeowner|contents) insurance\b/, "House insurance"],
  [/\b(insurance|prudential|axa|singlife|ntuc income|income insurance|aia|great eastern|manulife|aviva|fwd|tokio marine|hsbc life|chubb|msig|etiqa|sompo|allianz|careshield|medishield|eldershield)\b/, "Insurance"],
  [/coinhako|crypto|btc/, "Invest"],
  // Before Food: "hair bar", "nail cafe".
  [/\b(barber|barbers|barbershop|haircut|hair|salon|nail|nails|manicure|pedicure|lash|brow|waxing)\b/, "Grooming"],
  [/\b(grab \(ride\)|tada|gojek|ryde|comfort|cdg|zig|taxi|ez ?link|simplygo|transitlink|mrt|smrt|sbs|lta|bus|train|kcic|whoosh|ktm|mtr|parking|carpark|petrol|shell|esso|caltex|spc)\b/, "Transport"],
  [/\b(fairprice|ntuc|sheng siong|cold storage|giant|don don donki|redmart|prime supermarket|hao mart)\b/, "Groceries"],
  [/\b(kitchen|cafe|caf|coffee|kopi|teh|restaurant|food|foods|eat|eatery|eating|bistro|bakery|bak kut|chicken|rice|noodle|noodles|mee|western|thai|japanese|korean|chinese|indian|ramen|sushi|hawker|canteen|kopitiam|dining|toast|bar|grill|pizza|burger|mala|hotpot|dim sum|dumpling|bubble tea|boba|mcdonald|kfc|subway|starbucks|ya kun|toast box|old chang kee|grabfood|foodpanda|deliveroo|baan ?thai|jp kr)\b/, "Food"],
  [/\b(simba|singtel|starhub|m1|circles|sp services|sp group|town council|pacific ?light|geneco|senoko|tuas power|keppel electric|sembcorp power|city energy|city gas|myrepublic|viewqwest)\b/, "Bills"],
  [/\b(openrouter|openai|chatgpt|anthropic|claude|cursor|github|vercel|supabase|perplexity|midjourney|replit|grok|xai|x ai|elevenlabs|runway|lovable|windsurf|codeium|copilot|hugging ?face|digitalocean|cloudflare|netlify|heroku|aws|amazon web services|google cloud|gcp|namecheap|godaddy|porkbun)\b/, "Tech & AI"],
  [/\b(netflix|spotify|youtube|disney|apple com|icloud|google one|x subscription|notion|adobe|microsoft)\b/, "Subscription"],
  [/\b(guardian|watsons|clinic|pharmacy|polyclinic|dental|medical|hospital|unity)\b/, "Health"],
  [/\b(furnish\w*|furniture|ikea|metal fabri\w*|hardware|renovation|aircon|plumb\w*)\b/, "House"],
  [/\b(uniqlo|h&m|zara|cotton on|tommy|north face|nike|adidas|ovs|mango|cos|pull&bear|bershka|massimo dutti|charles & keith|pedro|calzature|shoes)\b/, "Fashion"],
  [/\b(shopee|lazada|amazon|aliexpress|taobao|qoo10|gain city|courts|harvey norman|best denki|challenger|ishopchangi)\b/, "Shopping"],
  [/\b(hotel|hotels|marriott|hilton|hyatt|ritz|carlton|shangri ?la|four seasons|mandarin oriental|accor|novotel|ibis|sofitel|pullman|fairmont|swissotel|ihg|intercontinental|holiday inn|crowne plaza|westin|sheraton|st regis|w hotel|aloft|mercure|airbnb|agoda|booking com|hostel|resort|villa|ryokan|capsule)\b/, "Hotels"],
  [/\b(airline|airlines|airasia|scoot|singapore airlines|sia|jetstar|cathay pacific|garuda|batik|lion air|emirates|qatar|trip com|traveloka|expedia|changi|airport|flight|flights)\b/, "Transport"],
  [/\b(donation|donations|donate|charity|charities|giving sg|giving\.sg|givingsg|simplygiving|community chest|comchest|red cross|salvation army|food from the heart|willing hearts|sg enable|church|temple|mosque|tithe|tithes|offering|zakat|fidyah|ang ?bao|ang ?pow|hongbao|yayasan|gereja|panti asuhan|masjid|vihara|pura)\b/, "Giving"],
  [/\b(cinema|golden village|shaw|cathay|steam|playstation|nintendo)\b/, "Entertainment"],
];

export function keywordCategory(merchantRaw: string, hint?: string): string | null {
  if (hint) return hint;
  const key = merchantKey(merchantRaw);
  for (const [re, cat] of RULES) if (re.test(key)) return cat;
  return null;
}

/**
 * Utilities that are almost always household costs in Singapore: electricity,
 * water/gas, town council, home broadband. (Mobile plans stay personal.)
 */
const HOUSEHOLD_UTILITY = /\b(sp group|sp services|sp digital|pacific ?light|geneco|senoko|tuas power|keppel electric|sembcorp power|union power|ohm energy|flo energy|city energy|city gas|town council|tc s&cc|s&cc|myrepublic|viewqwest|whizcomms|starhub broadband|singtel fibre|m1 fibre|home broadband|fibre broadband)\b/;

export function isHouseholdUtility(merchantRaw: string): boolean {
  return HOUSEHOLD_UTILITY.test(merchantKey(merchantRaw)) || HOUSEHOLD_UTILITY.test(merchantRaw.toLowerCase());
}

/** A trip spend's budget bucket follows its category: no separate "spent on" choice. */
export function tripBucketFor(category: string | null | undefined): "daily" | "transport" | "hotels" {
  return category === "Hotels" ? "hotels" : category === "Transport" ? "transport" : "daily";
}

/**
 * Paying a partner back for household spend she already made. Household, but not counted in
 * household spending: her spend is counted where it happened. See CLAUDE.md.
 */
export const SETTLE_UP = "Settle-up";
/** Interest paid on money a partner keeps with you: personal, never household. */
export const INTEREST = "Interest";
/** Insurance on the home: a household cost outside the partner's allowance (Bills pot). */
export const HOUSE_INSURANCE = "House insurance";

/** A household spend's pot follows its category. One-off projects are Ad hoc, not household. */
export function householdPotFor(category: string | null | undefined): "allowance" | "bills" | "settle" {
  return category === SETTLE_UP ? "settle"
    : category === "Bills" || category === "Insurance" || category === HOUSE_INSURANCE ? "bills" : "allowance";
}

/** Categories that fix the allocation: Settle-up and House insurance are household, Interest is personal. */
export function allocationForCategory(category: string | null | undefined, allocation: string, hasHousehold: boolean): string {
  if (category === SETTLE_UP || category === HOUSE_INSURANCE) return hasHousehold ? "household" : "personal";
  if (category === INTEREST && allocation === "household") return "personal";
  return allocation;
}
