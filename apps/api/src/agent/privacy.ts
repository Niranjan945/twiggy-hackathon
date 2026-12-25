import type { Account } from "@twiggy/db";
import type { ModelMessage } from "ai";
import { inIndia } from "./time.ts";

/**
 * What an AI provider may see (TD-55). modelStep sends only what outbound() returns; carts, approvals and answers are
 * checked against the originals, which stay on our side. This lowers exposure and is not anonymity: city, diet,
 * allergens and whatever else someone types still go out, and a phone number in words is not recognised.
 */
type Json = Record<string, unknown>;

export const SAVED_ADDRESS = "[saved address]";
const EMAIL = "[email removed]";
const PHONE = "[phone removed]";

type Allowed = true | { [key: string]: Allowed };
const all = (...keys: string[]) => Object.fromEntries(keys.map((key) => [key, true as const]));

const dish = all("dish_id", "name", "price", "rating", "veg_type", "spice_level", "listed_allergens");
const cart = {
  ...all("subtotal", "fees", "discount", "total", "needs_extra_confirmation"),
  restaurant: all("restaurant_id", "name", "is_open"),
  items: all("dish_id", "name", "quantity", "unit_price", "line_price", "listed_allergens"),
  budget: all("limit", "over_by", "is_hard_limit"),
  unsafe_items: all("dish_id", "name", "rule", "diet", "allergens"),
};
const order = { ...all("order_id", "status", "restaurant", "total", "delivery_address", "placed_at", "can_cancel", "minutes_until_delivery"), items: all("dish_id", "name", "quantity", "unit_price") };

/** Field by field, so a new field stays here until someone adds it. Left out: cart IDs and versions, and the second copy of every amount in paise. */
export const TOOL_FIELDS: Record<string, { [key: string]: Allowed }> = {
  search_restaurants: {
    ...all("city", "exact_match", "closed_matches", "available_cuisines"),
    restaurants: { ...all("restaurant_id", "name", "cuisine", "rating", "matching_dishes"), dishes: { ...dish, delivery_minutes: true } },
  },
  get_menu: {
    ...all("restaurant_id", "name", "city", "cuisine", "rating", "is_open", "delivers_to_you", "hidden_for_diet_or_allergens"),
    dishes: { ...dish, jain_friendly: true, prep_minutes: true },
  },
  add_to_cart: cart,
  view_cart: cart,
  preview_order: { ...cart, ...all("confirmation_id", "expires_at", "delivery_address", "delivery_minutes") },
  place_order: order,
  track_order: order,
  cancel_order: order,
};
const ERROR_FIELDS = {
  error: {
    ...all("code", "message", "dish", "restaurant", "rule", "diet", "allergens", "status", "city", "restaurant_city", "your_city", "total", "limit", "over_by", "needs_extra_confirmation"),
    items: all("dish_id", "name", "rule", "diet", "allergens"),
  },
};

/** The first digit of each script that people in India may type, so that ९८७६… is read like 9876…. */
const ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xff10];
/** The same length as the text, so that positions match. */
const plainDigits = (text: string) => text.replace(/[^\x00-\x7f]/g, (c) => {
  const zero = ZEROS.find((z) => c.charCodeAt(0) >= z && c.charCodeAt(0) < z + 10);
  return zero === undefined ? c : String(c.charCodeAt(0) - zero);
});

const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
/** Also payment names such as asha@okbank, which have no dot, and "asha at example dot com". */
const EMAILS = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*|[\w.+-]+\s*(?:\(at\)|\[at\]|\sat\s)\s*[\w-]+\s*(?:\(dot\)|\[dot\]|\sdot\s)\s*[a-z]{2,}/giu;
const SPACE = "[\\s().-]{0,3}";
/** An Indian mobile number, a landline with its area code, or any number written with a plus. */
const PHONES = new RegExp(`(?<![\\w.₹])(?:(?:(?:\\+|00)?91${SPACE}|0)?[6-9](?:${SPACE}\\d){9}|\\(?0\\d{2,4}\\)?[\\s-]{1,2}\\d{3,4}[\\s-]?\\d{4}|\\+\\d(?:${SPACE}\\d){7,14})(?!\\w)`, "g");

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const words = (text: string) => text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** The parts between commas that follow each other and name a house: "12 Lake Road" and "12 Lake Road, Kothrud", but not "Kothrud" alone. */
function partsOf(address: string): string[] {
  const parts = address.split(/[,\n;]/).slice(0, 10);
  return parts.flatMap((_, from) => parts.slice(from).map((_, more) => parts.slice(from, from + more + 1).join(",")))
    .filter((part) => /\p{N}/u.test(part) && /\p{L}/u.test(part) && part.trim().length >= 6);
}

/** Finds the addresses, whole or in part, however they are spaced or punctuated. */
function addressPattern(addresses: string[], city: string): RegExp | null {
  const spellings = addresses.flatMap((address) => [address, ...partsOf(address)])
    // An address of one plain word, such as the city, would remove that word from every sentence.
    .map(words).filter((w) => (w.length > 1 || /\p{N}/u.test(w[0] ?? "")) && w.join(" ").toLowerCase() !== city.toLowerCase())
    .sort((a, b) => b.join("").length - a.join("").length)
    .map((w) => w.map(escape).join("[^\\p{L}\\p{N}]{1,4}"));
  return spellings.length === 0 ? null : new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...new Set(spellings)].join("|")})(?![\\p{L}\\p{N}])`, "giu");
}

/** What the server writes when a person saved no address. It names only the city. */
const hidesNothing = (address: string) => /^Central .+ \(no address saved\)$/.test(address);

/** Every address that a tool returned in these messages. A person may have moved since. */
function addressesIn(messages: ModelMessage[]): string[] {
  return messages.flatMap((m) => (m.role === "tool" ? m.content : [])).flatMap((part) => {
    const value = part.type === "tool-result" && "value" in part.output ? part.output.value as Json | null : null;
    const address = value !== null && typeof value === "object" ? value.delivery_address : undefined;
    return typeof address === "string" && !hidesNothing(address) ? [address] : [];
  });
}

export type Mask = (text: string) => string;

/** Removes contact details from text. IDs that tool calls need stay as they are. */
export function maskFor(account: Pick<Account, "address" | "city">, messages: ModelMessage[] = []): Mask {
  const addresses = [...new Set([...(account.address ? [account.address, `${account.address}, ${account.city}`] : []), ...addressesIn(messages)])];
  const pattern = addressPattern(addresses, account.city);
  return (text) => text.split(UUID).map((piece, i) => {
    if (i % 2 === 1) return piece;
    const masked = (pattern ? piece.replace(pattern, SAVED_ADDRESS) : piece).replace(EMAILS, EMAIL);
    let result = "", from = 0;
    for (const match of plainDigits(masked).matchAll(PHONES)) {
      result += masked.slice(from, match.index) + PHONE;
      from = match.index + match[0].length;
    }
    return result + masked.slice(from);
  }).join("");
}

/** Models repeat a time as they read it, so they get India time. The stored result and the API keep UTC. */
const TIMES = new Set(["expires_at", "placed_at"]);

function pick(value: unknown, allowed: Allowed, mask: Mask): unknown {
  if (Array.isArray(value)) return value.map((inner) => pick(inner, allowed, mask));
  if (typeof value === "string") return mask(value);
  if (value === null || typeof value !== "object") return value;
  // An object where a plain value was expected is something nobody has looked at.
  if (allowed === true) return undefined;
  return Object.fromEntries(Object.entries(value).filter(([key]) => Object.hasOwn(allowed, key)).map(([key, inner]) => [
    key, TIMES.has(key) && typeof inner === "string" && !Number.isNaN(Date.parse(inner)) ? inIndia(inner)
      : key === "delivery_address" && typeof inner === "string" && !hidesNothing(inner) ? SAVED_ADDRESS : pick(inner, allowed[key]!, mask),
  ]));
}

/** A tool result as a model may see it. */
export const toolResultFor = (name: string, ok: boolean, result: unknown, mask: Mask) =>
  pick(result, ok ? (Object.hasOwn(TOOL_FIELDS, name) ? TOOL_FIELDS[name]! : {}) : ERROR_FIELDS, mask);

const maskAll = (value: unknown, mask: Mask): unknown => {
  if (typeof value === "string") return mask(value);
  if (Array.isArray(value)) return value.map((inner) => maskAll(inner, mask));
  return value !== null && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, maskAll(inner, mask)])) : value;
};

function messageFor(message: ModelMessage, mask: Mask): ModelMessage {
  const { role, content } = message;
  if (typeof content === "string") return { role, content: mask(content) } as ModelMessage;
  // Rebuilt from the parts we know. Anything else, such as provider data, is left out.
  return { role, content: (content as Json[]).flatMap((part): Json[] => {
    if (part.type === "text") return [{ type: "text", text: mask(part.text as string) }];
    if (part.type === "tool-call") return [{ type: "tool-call", toolCallId: part.toolCallId, toolName: part.toolName, input: maskAll(part.input, mask) }];
    if (part.type !== "tool-result") return [];
    const output = part.output as { type: string; value: unknown };
    const ok = output.type === "json";
    return [{ type: "tool-result", toolCallId: part.toolCallId, toolName: part.toolName, output: { type: ok ? "json" : "error-json", value: toolResultFor(part.toolName as string, ok, output.value, mask) } }];
  }) } as unknown as ModelMessage;
}

/** The complete text of a request to a provider. The originals are not changed. */
export function outbound(account: Pick<Account, "address" | "city">, request: { instructions: string; messages: ModelMessage[] }) {
  const mask = maskFor(account, request.messages);
  return { instructions: mask(request.instructions), messages: request.messages.map((m) => messageFor(m, mask)) };
}

/** Puts the address back into an answer for the person's own screen. The conversation keeps the placeholder. */
export function forPerson(text: string, addresses: string[]): string {
  const [address, ...others] = new Set(addresses);
  // Two orders with different addresses: naming one of them could be wrong.
  return text.replaceAll(SAVED_ADDRESS, () => (address === undefined || others.length > 0 ? "your saved address" : address));
}
