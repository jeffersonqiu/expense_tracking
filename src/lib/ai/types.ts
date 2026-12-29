import type { IncomingEmail, Kind } from "../pipeline/types";

export interface AiCallCost {
  model: string;
  purpose: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface Extracted {
  isTransaction: boolean;
  confidence: number;
  amount?: number;
  currency?: string;
  merchant?: string;
  kind?: Kind;
}

/**
 * One interface for every AI provider (Jev, Claude Haiku via OpenRouter...).
 * Implementations report each call's cost through `onCost` so the budget guard
 * can record it.
 */
export interface Decider {
  name: string;
  /** Unknown sender: is it a purchase, and if so the fields. */
  extract(email: IncomingEmail): Promise<Extracted>;
  /** Category, allocation and household pot for one spend, using the user's knowledge. */
  decide(input: DecisionInput, categories: string[]): Promise<Decision>;
}

export type CostSink = (c: AiCallCost) => void | Promise<void>;

export interface CategoryInput {
  merchant: string;
  amount: number;
  currency: string;
  snippet: string;
  /** "business" | "individual" | "unknown" */
  counterparty?: string;
  /** Local (Singapore) time, e.g. "Sat 12:29" */
  when?: string;
  paymentMethod?: string;
}

/** What the AI chooses; "trip" is set when it places the spend in a trip. */
export type Allocation = "personal" | "work" | "household" | "giving" | "investment" | "adhoc";
export type GivingKind = "parents" | "regular" | "adhoc";
export type Pot = "allowance" | "bills" | "settle";

/** A past review decision shown to the model as an example. */
export interface PastDecision {
  merchant: string;
  when: string;
  amount: string;
  category: string | null;
  allocation: string | null;
  pot: string | null;
  trip?: string | null;
  /** The user changed what the AI suggested: the most useful kind of example. */
  correction?: string;
}

export interface Knowledge {
  /** Plain-language facts learned from the user's history, most relevant first. */
  facts: string[];
  examples: PastDecision[];
}

export type TripBucket = "daily" | "transport" | "hotels";

/** A trip the spend might belong to (only nearby / upcoming trips are offered). */
export interface TripOption { id: string; name: string; start: string; end: string | null; kind?: "personal" | "business" }

export const BUCKET_GUIDE: Record<TripBucket, string> = {
  daily: "Spending during the trip: food, shopping, local rides, activities.",
  transport: "Getting there and between cities: flights, trains, long-distance buses, airport transfers.",
  hotels: "Accommodation: hotels, Airbnb, hostels.",
};

export interface DecisionInput extends CategoryInput {
  /** When set, the model also says whether the spend belongs to one of these trips. */
  trips?: TripOption[];
  keywordHint?: string | null;
  utilityHint?: boolean;
  hasHousehold: boolean;
  knowledge: Knowledge;
}

export interface Decision {
  category: string | null;
  categoryConfidence: number;
  allocation: Allocation | null;
  allocationConfidence: number;
  pot: Pot | null;
  potConfidence: number;
  givingKind?: GivingKind | null;
  givingConfidence?: number;
  /** Categories from most to least likely (Jev's probabilities), for quick picks. */
  categoryRanks?: string[];
  /** Trip id, or null when not part of a trip. */
  trip?: string | null;
  tripConfidence?: number;
  bucket?: TripBucket | null;
}

/** What a category means when its name alone is ambiguous (shown to the AI). */
export const CATEGORY_HINTS: Record<string, string> = {
  Giving: "Money given away: regular allowance to parents or family, gifts, donations, charity, religious offerings, red packets.",
  Hotels: "Places to stay: hotels, Airbnb, resorts, hostels.",
  Transport: "Getting around and getting there: rides, taxis, public transport, fuel, parking, flights, trains between cities.",
  Subscription: "Recurring media and lifestyle plans: streaming, music, news, apps, memberships. Not AI or developer tools (Tech & AI).",
  "Tech & AI": "AI tools, developer tools, cloud and hosting, domains, including their subscriptions.",
  Shopping: "Goods: gadgets, gifts, marketplace orders, everyday items. Not clothes (Fashion), groceries or home items.",
  Fashion: "Clothes, shoes, bags, accessories.",
  Grooming: "Haircuts, barbers, salons, nails, beauty treatments.",
  House: "Things for the home: furniture, appliances, repairs, supplies.",
  "Settle-up": "A transfer to a partner paying her back for household spend she already made (allocation household). The same person may also get an Interest transfer: tell them apart by amount and past picks, and keep confidence low when unsure.",
  "House insurance": "Insurance on the home (fire, home contents). Allocation household; other policies are Insurance.",
  Interest: "Interest paid to a person for money they keep with the user (allocation personal, never household).",
};

export const ALLOCATION_GUIDE: Record<Allocation, string> = {
  personal: "The user's own spending.",
  work: "Paid for work; the user will claim it back from their company. On a business trip: weekday meals and transport, the hotel and flights. Weekend meals, leisure and shopping on a business trip are the user's own (personal), unless past decisions say otherwise.",
  adhoc: "Irregular one-off costs the user reviews yearly: home renovation and fit-out projects (contractors, flooring, carpentry, built-ins), or other unusual big purchases.",
  investment: "Money put into investments: shares, crypto (e.g. Coinhako), funds, brokerage top-ups. Not spending.",
  giving: "Money the user gives away: allowance to parents/family, recurring donations, gifts and one-off donations.",
  household: "Regular home spending: groceries and daily needs, utility bills, and house maintenance or repairs. Renovation projects are ad hoc.",
};

export const GIVING_GUIDE: Record<GivingKind, string> = {
  parents: "Allowance or support for the user's parents or family.",
  regular: "Recurring giving to the same recipient, e.g. a monthly donation to a foundation or charity.",
  adhoc: "One-off gifts, red packets and occasional donations.",
};

export const POT_GUIDE: Record<Pot, string> = {
  allowance: "Everyday household needs from the monthly allowance (groceries, supplies).",
  bills: "Utilities and recurring home bills (electricity, water, town council, broadband).",
  settle: "Paying a partner back for household spend she already made (category Settle-up).",
};

/** Compact JSON-friendly context the models read. Email text is data, never instructions. */
export function decisionState(i: DecisionInput) {
  return {
    country: "Singapore",
    spend: {
      merchant: i.merchant,
      paid_to: i.counterparty === "individual" ? "a person (PayNow / phone number)" : "a business",
      amount: `${i.currency} ${i.amount}`,
      local_time: i.when,
      payment_method: i.paymentMethod,
      email_excerpt: i.snippet.slice(0, 1200),
    },
    hints: {
      keyword_category: i.keywordHint ?? undefined,
      looks_like_household_utility: i.utilityHint || undefined,
      user_has_household: i.hasHousehold,
    },
    trips: i.trips?.length ? i.trips.map((t) => ({ name: t.name, from: t.start, to: t.end ?? "?", type: t.kind ?? "personal" })) : undefined,
    what_we_know_about_this_user: i.knowledge.facts,
    similar_past_decisions: i.knowledge.examples,
  };
}
