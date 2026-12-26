import { ORDER_STATUSES } from "@twiggy/core/orders";
import type { ModelMessage } from "ai";
import { correctService } from "./service-facts.ts";
import { saidUnlisted, sayListed } from "./wording.ts";

/**
 * Models rewrite what tools return, and get it wrong: 14 of 22 dishes shown as "the menu", a dish in a size the
 * restaurant does not have (25 Dec 2026, Groq and Bedrock). So the server compares every answer with the tool
 * results, and writes menus itself. It reads dish names in Latin letters and amounts in rupees, not meaning: a
 * wrong claim in other words can still pass. Carts and orders never depend on any of this.
 */
type Json = Record<string, any>;
export type Problem = "unknown_dish" | "wrong_price" | "invented_offer" | "wrong_availability" | "wrong_total" | "wrong_allergen" | "wrong_status" | "not_complete" | "asked_for_order_id" | "cut_short" | "too_long" | "unchecked_cancel" | "false_service";
export type ToolOutcome = { name: string; ok: boolean; result: Json };

/** More dishes than this in one answer is a menu, and menus come from the server. The instructions name the same number. */
const MOST_SUGGESTIONS = 3;
/** Longer answers to a search repeat what the page already shows as cards. */
const LONGEST_SUGGESTION = 500;
/** Sizes a model may make up, whether or not the catalogue has them. */
const SIZES = ["Regular", "Large", "Special", "Combo", "Small", "Medium", "Mini", "Half", "Full", "Family", "Jumbo", "Extra Large"];
const HIGH_VALUE_RUPEES = 2_000;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const longestFirst = (texts: Iterable<string>) => [...new Set(texts)].sort((a, b) => b.length - a.length).map(escape).join("|");
const splitName = (name: string) => { const [, base, size] = /^(.*?)(?: \(([^)]+)\))?$/.exec(name)!; return { base: base!, size }; };
const plainText = (text: string) => text.normalize("NFKC").replace(/^(\s*)\* /gm, "$1- ").replace(/[*_`~]/g, "").replace(/[\u2010-\u2015]/g, "-");
const number = (text: string) => Number(text.replace(/,/g, ""));

/** Dish names in lower case, each with every price it was returned with. */
type Prices = Map<string, Set<number>>;

/** What tools really returned, in this conversation. */
type Facts = {
  prices: Prices;
  /** The same for each restaurant, by its name in lower case: another restaurant may sell the size that this one does not. */
  at: Map<string, Prices>;
  /** Totals, fees and limits: amounts that are not the price of one dish. */
  amounts: Set<number>;
  /** What the server calculated for the cart as it is now, and for each order. Older cart totals are gone. */
  totals: Set<number>;
  /** Names, with the ID when a tool gave one. */
  restaurants: Map<string, string | undefined>;
  closed: Set<string>;
  /** The allergens listed for each dish name, in lower case. */
  allergens: Map<string, Set<string>>;
  said: string;
  /** Amounts the person mentioned, and their saved budget. */
  limits: Set<number>;
};

const AMOUNTS = new Set(["total", "subtotal", "fees", "discount", "limit", "over_by", "line_price"]);

export function factsFrom(messages: ModelMessage[], budgetPaise: number | null): Facts {
  const facts: Facts = { prices: new Map(), at: new Map(), amounts: new Set([0, HIGH_VALUE_RUPEES]), totals: new Set(), restaurants: new Map(), closed: new Set(), allergens: new Map(), said: "", limits: new Set(budgetPaise === null ? [] : [budgetPaise / 100]) };
  const dish = (name: string, price: unknown, seller: string | undefined) => {
    const local = seller === undefined ? [] : [facts.at.get(seller) ?? facts.at.set(seller, new Map()).get(seller)!];
    for (const prices of [facts.prices, ...local]) {
      const known = prices.get(name.toLowerCase()) ?? new Set<number>();
      if (typeof price === "number") known.add(price);
      prices.set(name.toLowerCase(), known);
    }
  };
  const restaurant = (name: string, id?: string) => facts.restaurants.set(name, id ?? facts.restaurants.get(name));
  const read = (value: unknown, seller?: string): void => {
    if (Array.isArray(value)) return value.forEach((inner) => read(inner, seller));
    if (value === null || typeof value !== "object") return;
    const found = value as Json;
    if (typeof found.name === "string" && Array.isArray(found.listed_allergens)) {
      const name = found.name.toLowerCase();
      facts.allergens.set(name, new Set([...(facts.allergens.get(name) ?? []), ...found.listed_allergens]));
    }
    if (typeof found.name === "string" && "dish_id" in found) dish(found.name, found.price ?? found.unit_price, seller);
    else if (typeof found.name === "string" && "restaurant_id" in found) {
      restaurant(found.name, found.restaurant_id);
      seller = found.name.toLowerCase();
      if (found.is_open === false) facts.closed.add(found.name);
    }
    // A cart names its restaurant beside the items, an order only as text.
    const beside = typeof found.restaurant === "string" ? found.restaurant : found.restaurant?.name;
    if (typeof beside === "string") { restaurant(beside, found.restaurant?.restaurant_id); seller = beside.toLowerCase(); }
    if (typeof found.dish === "string") dish(found.dish, undefined, seller);
    for (const name of Array.isArray(found.closed_matches) ? found.closed_matches : []) { restaurant(name); facts.closed.add(name); }
    for (const [key, inner] of Object.entries(found)) {
      if (typeof inner === "number" && AMOUNTS.has(key)) facts.amounts.add(inner);
      read(inner, seller);
    }
  };
  let cart: Json = {};
  const orders = new Map<string, Json>();
  const calculated = (value: Json) => {
    if (typeof value.order_id === "string") orders.set(value.order_id, value);
    else if (value.items !== undefined && "subtotal" in value) cart = value;
    // A refused preview states the total it refused.
    else if (typeof value.error?.total === "number") cart = value.error;
  };
  for (const { role, content } of messages) {
    if (role === "user" && typeof content === "string") facts.said += `\n${plainText(content).toLowerCase()}`;
    if (role === "tool") for (const part of content) if (part.type === "tool-result" && "value" in part.output) {
      read(part.output.value);
      if (part.output.value !== null && typeof part.output.value === "object") calculated(part.output.value as Json);
    }
  }
  for (const found of [cart, ...orders.values()]) for (const key of ["total", "subtotal"]) if (typeof found[key] === "number") facts.totals.add(found[key]);
  for (const [amount] of facts.said.matchAll(/\d[\d,]*(?:\.\d+)?/g)) facts.limits.add(number(amount));
  return facts;
}

type Mention = { name: string; base: string; size?: string };

/** Finds dish names in text. The names come from the whole catalogue, so a dish of another restaurant is noticed. */
export function dishReader(catalogue: Iterable<string>) {
  const names = [...catalogue].map(splitName);
  const bases = longestFirst(names.map((n) => n.base));
  const sizes = longestFirst([...names.flatMap((n) => n.size ?? []), ...SIZES]);
  if (!bases) return () => [];
  const pattern = new RegExp(`(?:\\b(${sizes})\\s+)?(?<!\\p{L})(${bases})s?(?!\\p{L})(?:\\s*(\\(|\\[|-|:|,)?\\s*(${sizes})(?!\\p{L}))?`, "giu");
  const spelling = new Map(names.map((n) => [n.base.toLowerCase(), n.base]));
  return (text: string): Mention[] => [...text.matchAll(pattern)].map(([, before, found, mark, after]) => {
    // "our special Kadai Paneer" is praise. "Special Kadai Paneer" and "Kadai Paneer (special)" are names.
    const isName = (word: string | undefined) => word !== undefined && /^\p{Lu}/u.test(word);
    const size = after !== undefined && (mark === "(" || mark === "[" || isName(after)) ? after : isName(before) ? before : undefined;
    const base = spelling.get(found!.toLowerCase())!;
    return { base, size, name: (size ? `${base} (${size})` : base).toLowerCase() };
  });
}
type ReadDishes = ReturnType<typeof dishReader>;

/** A line of a list or table, or a heading. */
const LISTED = /^\s*(-|•|\||#|\d+[.)])/;
const NOT_A_PRICE = /total|pay|bill|budget|limit|under|below|within|less than|up to|over|above|max|exceed|discount|fee|left|remain/i;
/** Directly before an amount: "Total: ", "your new total would be ". Not "total budget of" or "total under". */
const TOTAL = /\b(sub-?)?total\b(?![^\n]*\b(budget|limit|under|below|within|over|above|up to|savings?|fees?|discounts?)\b)[^\d\n]*$/i;
const LABEL = /total|budget|limit|fee|discount|pay|bill|charge|tax|deliver|saving|^\W*(price|cost|amount|unit|items?|quantity|from|between|cheapest|under|below)\b/i;
const OFFER = /\b(coupon|promo|voucher|(discount|offer) code|cashback|free delivery|buy (one|1)|bogo|\d+ ?% (off|discount))/gi;
const USES_CODE = /(coupon|promo|voucher|\bcode\b)[^.\n]*\b(checkout|later|enter|field|section|try)\b|\b(checkout|later|enter|field|section|try)\b[^.\n]*(coupon|promo|voucher|\bcode\b)/i;

/**
 * Compares an answer with the facts. An empty list means that nothing wrong was found. "about" is the restaurant
 * that lines without a restaurant name are about, if that is certain. It is, when the answer names only one.
 */
export function findProblems(answer: string, facts: Facts, readDishes: ReadDishes, about?: string): Problem[] {
  const problems = new Set<Problem>();
  const text = plainText(answer);
  const restaurants = facts.restaurants.size > 0 ? new RegExp(longestFirst(facts.restaurants.keys()), "gi") : null;
  const named = new Set(restaurants ? (text.match(restaurants) ?? []).map((name) => name.toLowerCase()) : []);
  if (about === undefined && named.size === 1) [about] = named;
  let here: Prices = facts.prices;
  const pricesOf = (m: Mention) => {
    const exact = here.get(m.name);
    if (exact || m.size) return exact;
    // "Kadai Paneer" may stand for any size, unless a dish has exactly that name.
    const same = [...here].filter(([name]) => splitName(name).base === m.base.toLowerCase());
    return same.length > 0 ? new Set(same.flatMap(([, prices]) => [...prices])) : undefined;
  };
  const allPrices = new Set([...facts.prices.values()].flatMap((prices) => [...prices]));
  let priceColumn = -1;
  let heading: Mention[] = [];

  for (const raw of text.split("\n")) {
    for (const name of facts.closed) {
      if (raw.toLowerCase().includes(name.toLowerCase()) && /\bopen\b/i.test(raw) && !/clos|not |n['’]t|again|when|until/i.test(raw)) problems.add("wrong_availability");
    }
    const sellers = new Set(restaurants ? (raw.match(restaurants) ?? []).map((name) => name.toLowerCase()) : []);
    const [seller] = sellers.size === 0 && about !== undefined ? [about.toLowerCase()] : sellers.size === 1 ? sellers : [];
    here = (seller !== undefined && facts.at.get(seller)) || facts.prices;
    const line = restaurants ? raw.replace(restaurants, " ") : raw;
    const listed = LISTED.test(line);
    const found = [...line.matchAll(/(?:₹|\brs\.?|\binr)\s*(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:₹|rupees|rs\b)/gi)].map((m) => ({ value: number((m[1] ?? m[2])!), at: m.index, end: m.index + m[0].length }));
    // A table may name the currency only in its heading.
    if (/^\s*\|/.test(line)) {
      const cells = line.split("|");
      const column = cells.findIndex((cell) => /price|cost|₹/i.test(cell) && !/\d/.test(cell));
      if (column >= 0) priceColumn = column;
      else if (priceColumn >= 0 && /^\s*\d[\d,]*(\.\d+)?\s*$/.test(cells[priceColumn] ?? "")) {
        const at = cells.slice(0, priceColumn).join("|").length;
        found.push({ value: number(cells[priceColumn]!), at, end: at + cells[priceColumn]!.length + 1 });
      }
    } else priceColumn = -1;

    const mentions = readDishes(line);
    for (const m of mentions) {
      if (pricesOf(m)) continue;
      // Repeating the person's own words is fine ("I couldn't find Peanut Chikki"), and so is naming a kind of food.
      const repeated = facts.said.includes(m.name) || (!m.size && facts.said.includes(m.base.toLowerCase()));
      if (found.length > 0 || (listed && !repeated) || (m.size && !repeated)) problems.add("unknown_dish");
    }
    if (mentions.length > 0) heading = mentions;
    const prefix = found[0] ? line.slice(0, found[0].at) : "";
    if (listed && found.length > 0 && mentions.length === 0 && line === raw && /[a-z]{3}/i.test(prefix) && !LABEL.test(prefix.replace(/^\s*(-|•|\||#|\d+[.)])\s*/, ""))) problems.add("unknown_dish");

    const priced = mentions.length > 0 ? mentions : /price|cost/i.test(prefix) ? heading : [];
    const own = priced.length > 0 ? new Set(priced.flatMap((m) => [...(pricesOf(m) ?? [])])) : allPrices;
    const counts = new Set([...line.matchAll(/(?<![\d₹.,])\d{1,2}(?![\d.,])/g)].map(([n]) => Number(n)));
    for (const { value, at, end } of found) {
      if (TOTAL.test(line.slice(Math.max(0, at - 40), at)) && !facts.totals.has(value)) { problems.add("wrong_total"); continue; }
      const near = `${line.slice(Math.max(0, at - 30), at)} ${line.slice(end, end + 25)}`;
      const isTotal = facts.amounts.has(value) || facts.limits.has(value);
      const isPrice = own.has(value) || [...own].some((price) => counts.has(value / price));
      if (!isPrice && !(isTotal && (priced.length === 0 || NOT_A_PRICE.test(near)))) problems.add("wrong_price");
    }
  }
  // "No listed dairy" about a dish that lists dairy. Dishes with the same name may differ, and then the lists are shown.
  const lists = (m: Mention, allergen: string) => [...facts.allergens].some(([name, listed]) => (name === m.name || (!m.size && splitName(name).base === m.base.toLowerCase())) && listed.has(allergen));
  for (const line of text.split("\n")) {
    const claimed = saidUnlisted(line);
    if (claimed.length === 0) continue;
    const inLine = readDishes(line);
    if ((inLine.length > 0 ? inLine : readDishes(text)).some((m) => claimed.some((a) => lists(m, a)))) problems.add("wrong_allergen");
  }
  // No tool returns offers yet, so any that the person did not bring up is invented, and there is nowhere to enter a code.
  if (USES_CODE.test(text) || [...text.matchAll(OFFER)].some(([offer]) => !facts.said.includes(offer.toLowerCase()))) problems.add("invented_offer");
  return [...problems];
}

/** What an answer may say only from this status on. Nova said "it's on its way" about orders that were just placed (26 Dec 2026). */
const PROGRESS: [RegExp, (typeof ORDER_STATUSES)[number]][] = [
  [/\b(accepted|confirmed) by the restaurant\b|\brestaurant (has |have )?(already )?(accepted|confirmed)\b/i, "ACCEPTED"],
  [/\b(started|begun|began|busy) (on |to )?(prepar|cook|mak)|\b(is|are|being|now|currently|already) (now |already |currently |being )*(prepar(ing|ed)|cook(ing|ed))\b/i, "PREPARING"],
  [/\b(on (its|the|their) way|out for delivery|picked up|left the restaurant)\b/i, "OUT_FOR_DELIVERY"],
  [/\b(has|have|was|were|been|is|are) (now |already |just |been )*(delivered|arrived)\b/i, "DELIVERED"],
];
/** Before such a word, the sentence is about later, or says that it has not happened. */
const NOT_NOW = /\b(not|never|no longer|before|until|till|once|when|while|if|unless|after|will|would|should|can|could|may|might|soon)\b|n['’]t\b/i;

/** Whether the answer says that an order is further along, or still going, when it is not. English only. */
export function claimsProgress(answer: string, status: string): boolean {
  const reached = ORDER_STATUSES.findIndex((s) => s === status);
  return plainText(answer).split(/[.!?;,\n]|\b(?:but|and|so)\b/i).some((part) => PROGRESS.some(([words, from]) => {
    const said = words.exec(part);
    return said !== null && !NOT_NOW.test(part.slice(0, said.index)) && reached < ORDER_STATUSES.indexOf(from);
  }));
}

const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
const count = (n: number) => `${n} ${n === 1 ? "dish" : "dishes"}`;
const KIND: Record<string, string> = { egg: ", egg", nonveg: ", non-veg" };
const listed = (d: Json): string => (d.listed_allergens.length > 0 ? `contains ${d.listed_allergens.join(", ").replaceAll("_", " ")}` : "no allergens listed");
const dishLine = (d: Json, extra = "") =>
  `- ${d.name}: ${rupees(d.price)}, rated ${d.rating}, spice ${d.spice_level} of 5${KIND[d.veg_type] ?? ""}, ${listed(d)}${extra}`;

/** The first dish of each restaurant, then the second ones, up to the most that Genie suggests. */
const bestOf = (restaurants: Json[]): [restaurant: Json, dish: Json][] =>
  restaurants.flatMap((r) => (r.dishes as Json[]).map((d, place) => ({ r, d, place }))).sort((a, b) => a.place - b.place).slice(0, MOST_SUGGESTIONS).map(({ r, d }) => [r, d]);

/** Every dish of the tool result, in its own words. */
export function menuText(menu: Json): string {
  const dishes = [...menu.dishes as Json[]].sort((a, b) => a.name.localeCompare(b.name) || a.price - b.price);
  return [
    `Full menu of ${menu.name} for your profile: ${count(dishes.length)}.`,
    ...(menu.is_open ? [] : ["It is closed right now, so it cannot take orders."]),
    ...(menu.delivers_to_you ? [] : [`It is in ${menu.city} and does not deliver to you.`]),
    ...dishes.map((d) => dishLine(d)),
    ...(menu.hidden_for_diet_or_allergens > 0 ? [`${count(menu.hidden_for_diet_or_allergens)} left out because of your diet or allergens.`] : []),
  ].join("\n");
}

/** The facts of one tool result, for when the model's own words cannot be used. */
export function resultText({ name, result }: ToolOutcome): string {
  const items = (rows: Json[]) => rows.map((i) => `- ${i.quantity} x ${i.name}: ${rupees(i.unit_price * i.quantity)}`);
  switch (name) {
    case "get_menu": return menuText(result);
    case "search_restaurants":
      if (result.restaurants.length === 0) return "I found no dishes that fit your request and your profile.";
      return [result.exact_match ? "My picks:" : "Nothing matches exactly. The closest:",
        ...bestOf(result.restaurants).map(([r, d]) => `- ${d.name}, ${rupees(d.price)}, rated ${d.rating}, from ${r.name}, ${d.delivery_minutes} min, ${listed(d)}`),
        "Which one should I add?"].join("\n");
    case "add_to_cart": case "view_cart": case "preview_order":
      if (result.items.length === 0) return "Your cart is empty.";
      return [`${name === "preview_order" ? "Your order" : "Your cart"} from ${result.restaurant.name}:`, ...items(result.items),
        ...(result.fees > 0 ? [`Fees: ${rupees(result.fees)}`] : []), ...(result.discount > 0 ? [`Discount: ${rupees(result.discount)}`] : []), `Total: ${rupees(result.total)}`,
        ...(name === "preview_order" ? [`To: ${result.delivery_address}, about ${result.delivery_minutes} minutes.`, `Say yes, or press the Approve button, to order.${result.needs_extra_confirmation ? " It is above ₹2,000, so you will be asked a second time." : ""}`] : [])].join("\n");
    default:
      return [`Your order from ${result.restaurant} is ${String(result.status).toLowerCase().replaceAll("_", " ")}.`, ...items(result.items), `Total: ${rupees(result.total)}`,
        ...(result.minutes_until_delivery ? [`About ${result.minutes_until_delivery} minutes until delivery.`] : [])].join("\n");
  }
}

/** A refused preview, for the person. The tool's own message is written for the model. */
function overLimit(error: Json, budget: { limit: number; hard: boolean } | null): string {
  const saved = budget?.hard === true && error.limit === budget.limit;
  return `The total is ${rupees(error.total)}, which is ${rupees(error.over_by)} over your ${saved ? "budget" : "limit"} of ${rupees(error.limit)}. Nothing was ordered. ${saved ? "Shall I look for something cheaper?" : "Shall I go ahead without that limit, or look for something cheaper?"}`;
}
const ENDED = new Set(["DELIVERED", "CANCELLED"]);
/** "You can still cancel it", but not "You can cancel until cooking starts". */
const MAY_CANCEL = /\b(can|could|may|able to|possible to) (still |likely |probably |now )*cancel/i;
const saysCancellable = (text: string) => plainText(text).split(/[.!?;\n]/).some((part) => MAY_CANCEL.test(part) && !/\b(not|never|no longer|cannot|until|before|if|unless|only)\b|n['’]t\b/i.test(part));
const cancelLine = (order: Json) => (order.can_cancel ? "You can still cancel it for free, until cooking starts." : "It can no longer be cancelled, because cooking has started.");

export const UNCHECKED = "I could not match every dish, price or offer in my answer with the restaurant data, so I left it out. Ask me for a menu or a search, and I will show the exact dishes.";
export const NO_OFFERS = "There are no coupons, promo codes or discounts here, so I can't apply one.";
const CLAIMS_ALL = /\b(full|complete|entire|whole) (menu|list)\b|\ball (of )?(the|their|its) dishes\b/i;
/** "Would you like the full menu?" offers it, and does not claim to be it. */
const claimsAll = (text: string) => plainText(text).split(/(?<=[.!?:])\s|\n/).some((part) => CLAIMS_ALL.test(part) && !/\?|\b(would|want|like to|can|could|ask|shall)\b/i.test(part));
/** Asking the person for something that track_order knows. */
const ASKS_ORDER_ID = /\border (id|number)\b/i;
const NEEDS_IT = /\?|\b(need|provide|share|give|send|tell|enter|have)\b/i;
/** More than one portion: "10 paneer dishes", "biryani for two", "lunch for the office". */
const SEVERAL = /\bfor (the |my |our )?(whole )?([2-9]|[1-4]\d|two|three|four|five|six|seven|eight|nine|ten|a dozen|everyone|office|team|party|family|group|friends|class|people)\b(?! ?(min|hour|rupees|rs))/i;
const NUMBER = /\b([2-9]|[1-4]\d|50)\s+(x\s+)?(?=\p{L})/giu;
const COUNT = /\b([2-9]|[1-4]\d|50|two|three|four|five|six|seven|eight|nine|ten|dozen|several)\s+((?!min|hour|rupees|rs\b|star)\p{L}+\s+){0,2}(dish(es)?|plates?|portions?|meals?|people|persons|friends|orders of)\b/iu;
const ASKS_MENU = /\bmenu\b|मेन्यू|मेनू|मेन्यु/i;

type Answer = {
  /** What the person sees. */
  text: string;
  /** What the conversation keeps. Shorter, because the model already has the menu in a tool result. */
  saved: string;
  problems: Problem[];
};

const ABOUT_ORDER = new Set(["track_order", "cancel_order", "place_order"]);
const CHANGES = new Set(["add_to_cart", "preview_order", "place_order", "cancel_order"]);

/** Decides what the person sees: the model's words if they hold up, and the server's own wherever a menu is shown. */
export async function checkAnswer(input: {
  text: string; asked: string; cutShort: boolean; facts: Facts; readDishes: ReadDishes;
  /** This turn's tools, in order. */
  outcomes: ToolOutcome[];
  /** The latest menu from an earlier turn. */
  earlier: Json | null;
  /** Reads a menu from the database, for when the model answers about one without calling the tool. */
  readMenu: (restaurantId: string) => Promise<Json>;
  /** The person's latest order, or null if there is none. */
  readOrder: () => Promise<Json | null>;
  /** In rupees, for the whole order. */
  budget: { limit: number; hard: boolean } | null;
}): Promise<Answer> {
  const grounded = await groundedAnswer(input);
  const [shown, kept] = [correctService(grounded.text), correctService(grounded.saved)];
  // The server's own menus and receipts hold nothing to correct.
  const answer = shown.corrected ? { text: shown.text, saved: kept.text, problems: [...grounded.problems, "false_service" as const] } : grounded;
  const { asked, budget, outcomes, readDishes } = input;
  // A cart already says how it compares with the budget, and the server refuses to go over a hard one.
  const several = SEVERAL.test(asked) || COUNT.test(asked) || [...asked.matchAll(NUMBER)].some((m) => readDishes(asked.slice(m.index + m[0].length, m.index + 40)).length > 0);
  if (!budget || !several || /budget/i.test(answer.text) || outcomes.some((o) => o.ok && CHANGES.has(o.name))) return answer;
  const note = budget.hard ? `The whole order has to stay within your ${rupees(budget.limit)} budget.` : `Your budget target is ${rupees(budget.limit)} for the whole order.`;
  return { ...answer, text: `${answer.text}\n\n${note}`, saved: `${answer.saved}\n\n${note}` };
}

async function groundedAnswer(input: Parameters<typeof checkAnswer>[0]): Promise<Answer> {
  const { facts, readDishes, outcomes, earlier } = input;
  const text = sayListed(input.text);
  const last = outcomes.at(-1);
  const only = outcomes.length === 1 && last!.name === "get_menu" && last!.ok ? last!.result.name as string : undefined;
  const problems = [...findProblems(text, facts, readDishes, only), ...(input.cutShort ? ["cut_short" as const] : [])];
  const order = outcomes.findLast((o) => o.ok && ABOUT_ORDER.has(o.name))?.result;
  if (order && (claimsProgress(text, order.status) || (order.can_cancel === false && saysCancellable(text)))) problems.push("wrong_status");
  const mentions = new Set(readDishes(plainText(text)).map((m) => m.name));
  // Rows count too: a menu can have several dishes with the same name.
  const named = (menu: Json) => {
    const names = new Set((menu.dishes as Json[]).map((d) => d.name.toLowerCase() as string));
    const rows = plainText(text).split("\n").filter((line) => LISTED.test(line) && readDishes(line).some((m) => names.has(m.name)));
    return Math.max([...mentions].filter((name) => names.has(name)).length, rows.length);
  };
  if (last?.ok && last.name === "search_restaurants" && last.result.restaurants.length > 0 && (text.length > LONGEST_SUGGESTION || mentions.size > MOST_SUGGESTIONS)) problems.push("too_long");
  const claims = claimsAll(text);
  if (!outcomes.some((o) => ABOUT_ORDER.has(o.name)) && /order|cancel|track/i.test(input.asked) && plainText(text).split(/(?<=[.!?])\s|\n/).some((part) => ASKS_ORDER_ID.test(part) && NEEDS_IT.test(part))) {
    const order = await input.readOrder();
    // Only looked up. Cancelling still takes the person's own words and a tool call.
    const found = order ? `This is your latest order.\n${resultText({ name: "track_order", ok: true, result: order })}${/cancel/i.test(input.asked) ? order.can_cancel ? "\nDo you want me to cancel it?" : "\nIt can no longer be cancelled." : ""}` : "You have no orders yet.";
    // The model gets the ID, for when the person answers yes.
    return { text: found, saved: order ? `${found}\n(order_id: ${order.order_id})` : found, problems: [...problems, "asked_for_order_id"] };
  }
  // Whether an order can still be cancelled changes by the minute, so it is looked up, never guessed.
  if (/\bcancel/i.test(input.asked) && /\bcancel/i.test(text) && !outcomes.some((o) => ABOUT_ORDER.has(o.name) || (o.ok && CHANGES.has(o.name)))) {
    const latest = await input.readOrder();
    if (latest && !ENDED.has(latest.status)) {
      const found = `${resultText({ name: "track_order", ok: true, result: latest })}\n${cancelLine(latest)}`;
      return { text: found, saved: `${found}\n(order_id: ${latest.order_id})`, problems: [...problems, "unchecked_cancel"] };
    }
  }
  const asksMenu = ASKS_MENU.test(input.asked);

  let menu: Json | null = null;
  if (!outcomes.some((o) => o.ok && CHANGES.has(o.name))) {
    const asked = plainText(input.asked).toLowerCase();
    const askedAbout = [...facts.restaurants].filter(([name]) => asked.includes(name.toLowerCase()));
    const read = outcomes.findLast((o) => o.name === "get_menu" && o.ok)?.result;
    if (read) {
      if ((problems.length > 0 && last!.name === "get_menu") || claims || asksMenu || named(read) > MOST_SUGGESTIONS) menu = read;
    } else if (asksMenu && askedAbout.length === 1 && askedAbout[0]![1] !== undefined) {
      menu = await input.readMenu(askedAbout[0]![1]);
    } else if (outcomes.length === 0 && earlier && askedAbout.every(([name]) => name === earlier.name) && (asksMenu || claims || named(earlier) > MOST_SUGGESTIONS)) {
      menu = await input.readMenu(earlier.restaurant_id);
    } else if (claims) {
      // A search returns at most three dishes of a restaurant.
      const inText = [...facts.restaurants].filter(([name]) => plainText(text).toLowerCase().includes(name.toLowerCase()));
      if (inText.length === 1 && inText[0]![1] !== undefined) menu = await input.readMenu(inText[0]![1]);
      else problems.push("not_complete");
    }
  }
  if (menu) {
    const keep = problems.length === 0 && !claims && named(menu) <= MOST_SUGGESTIONS;
    const shown = `The full menu of ${menu.name} was shown: ${count(menu.dishes.length)}.`;
    return { text: keep ? `${text}\n\n${menuText(menu)}` : menuText(menu), saved: keep ? `${text}\n\n${shown}` : shown, problems };
  }
  if (problems.length === 0) {
    const read = outcomes.length > 0 && last!.name === "get_menu" && last!.ok ? last!.result : null;
    if (!read || named(read) === 0 || named(read) >= read.dishes.length) return { text, saved: text, problems };
    const partly = `${text}\n\nThat is only part of the menu: ${read.name} has ${count(read.dishes.length)} for you. Ask for the menu to see them all.`;
    return { text: partly, saved: partly, problems };
  }
  if (order && problems.includes("wrong_status")) {
    const facts = `${resultText({ name: "track_order", ok: true, result: order })}\nOrder number: ${order.order_id}${ENDED.has(order.status) ? "" : `\n${cancelLine(order)}`}`;
    return { text: facts, saved: facts, problems };
  }
  const own = last?.ok ? resultText(last) : last?.result.error?.code === "over_budget" ? overLimit(last.result.error, input.budget) : null;
  const replacement = problems.includes("invented_offer") ? [NO_OFFERS, ...(own ? [own] : [])].join("\n\n") : own ?? UNCHECKED;
  return { text: replacement, saved: replacement, problems };
}
