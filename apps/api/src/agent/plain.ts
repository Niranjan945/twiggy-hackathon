import { searchWords } from "@twiggy/db";

export type PlainWish = { query?: string; max_price?: number; min_spice?: number; max_spice?: number; max_delivery_minutes?: number };

/** Allergies, diets, refusals and anything about a cart or order need understanding, not word matching. */
const NEEDS_UNDERSTANDING = /allerg|intoleran|without|avoid|\b(no|not|non|free|except|vegan|veg|vegetarian|eggetarian|jain|halal)\b|n['’]t\b|\b(cancel|track|where|cart|dabba|remove|address|yes|approve|instead)\b/;

/**
 * Reads a simple wish without an AI model, for when none can answer. Returns
 * null unless it is sure: a missed "no peanuts" would be worse than no answer.
 */
export function readPlainWish(text: string, food: ReadonlySet<string>): PlainWish | null {
  const mildFirst = text.toLowerCase().replace(/\b(not|less|no) (too |very |so )?spicy( at all)?/g, "mild");
  if (NEEDS_UNDERSTANDING.test(mildFirst)) return null;
  const price = /(?:under|below|within|less than|up ?to|max(?:imum)?)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})(?!\d|\s*min)/.exec(mildFirst);
  const minutes = /(\d{1,3})\s*min/.exec(mildFirst);
  const query = searchWords(mildFirst).filter((word) => food.has(word)).join(" ");
  const wish: PlainWish = {
    ...(query && { query: query.slice(0, 100) }),
    ...(price && { max_price: Number(price[1]) }),
    ...(/\bmild\b/.test(mildFirst) ? { max_spice: 2 } : /\bspic(y|iest)\b/.test(mildFirst) ? { min_spice: 3 } : {}),
    ...(minutes && Number(minutes[1]) > 0 && { max_delivery_minutes: Number(minutes[1]) }),
  };
  return Object.keys(wish).length > 0 ? wish : null;
}

/** Says exactly what was searched for, so that nothing misunderstood stays hidden. */
export const describeWish = (w: PlainWish) => [
  w.query ?? "any dish", w.max_price && `up to ₹${w.max_price} a dish`, w.min_spice && "spicy", w.max_spice && "mild", w.max_delivery_minutes && `within ${w.max_delivery_minutes} minutes`,
].filter(Boolean).join(", ");
