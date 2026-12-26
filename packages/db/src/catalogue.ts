import { centreOf, deliveryMinutes, travelMinutes, type Place } from "@twiggy/core/orders";
import { readExclusions, safetyProblem } from "@twiggy/core/policy";
import { and, asc, eq, or, sql } from "drizzle-orm";
import { hardBudget, type Account } from "./accounts.ts";
import type { Db } from "./dataset.ts";
import { OrderingError } from "./orders.ts";
import * as schema from "./schema.ts";

const DISHES_PER_RESTAURANT = 3;

/** Where the food goes: the user's address, or the centre of their city's restaurants if they gave none. */
export async function deliveryPlace(db: Db, account: Account): Promise<Place & { label: string }> {
  if (account.lat !== null && account.lng !== null) {
    return { lat: account.lat, lng: account.lng, label: account.address ?? account.city };
  }
  const places = await db.select({ lat: schema.restaurant.lat, lng: schema.restaurant.lng })
    .from(schema.restaurant).where(eq(schema.restaurant.city, account.city));
  if (places.length === 0) throw new OrderingError("wrong_city", { city: account.city });
  return { ...centreOf(places), label: account.address ? `${account.address}, ${account.city}` : `Central ${account.city} (no address saved)` };
}

export type Search = {
  query?: string;
  maxPricePaise?: number;
  minSpice?: number;
  maxSpice?: number;
  maxDeliveryMinutes?: number;
  /** A cuisine of the city, matched exactly. Anything else counts as search words. */
  cuisine?: string;
  vegOnly?: boolean;
  minRating?: number;
  sort?: "best" | "price" | "fastest";
  limit?: number;
};

/** Other names for a cuisine, by one of its words. */
const ALSO: Record<string, string> = { sweet: "dessert", chaat: "street" };

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));

/** Words that name no dish, cuisine or restaurant. Diet, spice and price have their own rules, so searching for them would find nothing. */
const FILLER = new Set(words("a an the some something for with and of or me i want order get food dish meal lunch dinner breakfast snack nice good spicy mild light vegetarian jain please "
  + "any anything everything whatever item dishes best top cheap cheapest popular tasty delicious eat hungry choice"));

/** The words of a request that can be searched for. */
export const searchWords = (text: string) => words(text).filter((word) => !FILLER.has(word));

/** Every word that names a dish or cuisine, in any city. */
export async function foodWords(db: Db): Promise<Set<string>> {
  const { restaurant: r, dish: d } = schema;
  const [dishes, cuisines] = await Promise.all([db.selectDistinct({ text: d.name }).from(d), db.selectDistinct({ text: r.cuisine }).from(r)]);
  return new Set([...Object.keys(ALSO), ...[...dishes, ...cuisines].flatMap((row) => words(row.text))]);
}

/** The name of every dish, in any city. For noticing names that no tool returned. */
export async function dishNames(db: Db): Promise<string[]> {
  return (await db.selectDistinct({ name: schema.dish.name }).from(schema.dish)).map((row) => row.name);
}

/**
 * Open restaurants in the user's city with dishes they can have. A city has
 * about 500 dishes, so one query fetches them and the rules run in code, where
 * the cart and the order use the same ones. Descriptions are never returned:
 * they are untrusted, and eight hold prompt injections.
 */
export async function searchRestaurants(db: Db, account: Account, search: Search) {
  const { restaurant: r, dish: d } = schema;
  // "No dairy" is a safety rule, not a search word. Only the saved profile is enforced from the cart to the order, so
  // showing filtered dishes for an allergen that is not saved would promise something nobody checks later (TD-59).
  const excluded = [search.query, search.cuisine].map((text) => readExclusions(text ?? ""));
  const unsaved = [...new Set(excluded.flatMap((e) => e.allergens))].filter((a) => !account.allergens.includes(a));
  if (unsaved.length > 0) throw new OrderingError("allergen_not_saved", { allergens: unsaved });
  const [place, food] = await Promise.all([deliveryPlace(db, account), foodWords(db)]);
  const rows = await db.select({
    restaurantId: r.id, restaurant: r.name, cuisine: r.cuisine, restaurantRating: r.rating, lat: r.lat, lng: r.lng, isOpen: r.isOpen,
    dishId: d.id, name: d.name, vegType: d.vegType, jainFriendly: d.jainFriendly, spiceLevel: d.spiceLevel,
    allergens: d.allergens, pricePaise: d.pricePaise, prepMinutes: d.prepMinutes, rating: d.rating,
  }).from(d).innerJoin(r, eq(r.id, d.restaurantId)).where(eq(r.city, account.city));

  // Models also send "Jain" or "street food" here. What is not a cuisine of this city is searched as words instead.
  const asked = search.cuisine?.trim().toLowerCase();
  const cuisine = rows.some((row) => row.cuisine.toLowerCase() === asked) ? asked : undefined;
  const ceiling = Math.min(search.maxPricePaise ?? Infinity, hardBudget(account) ?? Infinity);
  const allowed = rows
    .map((row) => ({ ...row, deliveryMinutes: deliveryMinutes({ prepMinutes: row.prepMinutes, travelMinutes: travelMinutes(row, place) }) }))
    .filter((row) => !safetyProblem(account, row) && row.pricePaise <= ceiling
      && row.spiceLevel >= (search.minSpice ?? 0) && row.spiceLevel <= (search.maxSpice ?? 5)
      && row.deliveryMinutes <= (search.maxDeliveryMinutes ?? Infinity)
      && row.rating >= (search.minRating ?? 0) && (!search.vegOnly || row.vegType === "veg")
      && (cuisine === undefined || row.cuisine.toLowerCase() === cuisine));

  // The profile enforces every exclusion that was named, so those words need no match.
  const wanted = searchWords(`${excluded[0]!.rest} ${cuisine === undefined ? excluded[1]!.rest : ""}`);
  const found = allowed.map((row) => {
    const dishText = new Set(words(`${row.name} ${row.cuisine}`));
    const seller = new Set(words(row.restaurant));
    // "Biryani Express" may sell only desserts. Its name counts when the user names it, not when they want biryani.
    const named = wanted.some((w) => seller.has(w) && !food.has(w));
    return { row, matches: wanted.filter((w) => dishText.has(w) || dishText.has(ALSO[w] ?? w) || (named && seller.has(w))).length };
  });
  const exact = found.filter((f) => f.matches === wanted.length);
  const open = exact.filter((f) => f.row.isOpen);
  // Nothing matches every word: offer the closest dishes, clearly marked as not exact.
  const partial = found.filter((f) => f.row.isOpen && f.matches > 0);
  const most = Math.max(0, ...partial.map((f) => f.matches));
  const chosen = (open.length > 0 ? open : partial.filter((f) => f.matches === most)).map((f) => f.row);

  const quality = (row: (typeof chosen)[number]) => row.rating * 0.6 + row.restaurantRating * 0.4;
  const compare = {
    best: (a, b) => quality(b) - quality(a) || a.pricePaise - b.pricePaise,
    price: (a, b) => a.pricePaise - b.pricePaise || quality(b) - quality(a),
    fastest: (a, b) => a.deliveryMinutes - b.deliveryMinutes || quality(b) - quality(a),
  } satisfies Record<string, (a: (typeof chosen)[number], b: (typeof chosen)[number]) => number>;
  chosen.sort((a, b) => compare[search.sort ?? "best"](a, b) || (a.dishId < b.dishId ? -1 : 1));

  const groups = [...Map.groupBy(chosen, (row) => row.restaurantId).values()].slice(0, search.limit ?? 5);
  return {
    city: account.city,
    exactMatch: open.length > 0,
    closedMatches: open.length > 0 ? [] : [...new Set(exact.filter((f) => !f.row.isOpen).map((f) => f.row.restaurant))],
    /** What the user could have instead, when nothing matched exactly. */
    availableCuisines: open.length > 0 ? [] : [...new Set(allowed.filter((row) => row.isOpen).map((row) => row.cuisine))].sort(),
    restaurants: groups.map((dishes) => ({
      restaurantId: dishes[0]!.restaurantId, name: dishes[0]!.restaurant, cuisine: dishes[0]!.cuisine, rating: dishes[0]!.restaurantRating,
      matchingDishes: dishes.length,
      dishes: dishes.slice(0, DISHES_PER_RESTAURANT).map(({ dishId, name, pricePaise, rating, vegType, spiceLevel, allergens, deliveryMinutes: minutes }) =>
        ({ dishId, name, pricePaise, rating, vegType, spiceLevel, listedAllergens: allergens, deliveryMinutes: minutes })),
    })),
  };
}

/** Cuisines with an open restaurant and at least one dish this user can have, so that no choice leads nowhere. */
export async function openCuisines(db: Db, account: Account) {
  const { restaurant: r, dish: d } = schema;
  const rows = await db.select({ id: r.id, cuisine: r.cuisine, vegType: d.vegType, jainFriendly: d.jainFriendly, allergens: d.allergens, pricePaise: d.pricePaise })
    .from(d).innerJoin(r, eq(r.id, d.restaurantId)).where(and(eq(r.city, account.city), eq(r.isOpen, true)));
  const allowed = rows.filter((row) => !safetyProblem(account, row) && row.pricePaise <= (hardBudget(account) ?? Infinity));
  return [...Map.groupBy(allowed, (row) => row.cuisine)]
    .map(([cuisine, dishes]) => ({ cuisine, restaurants: new Set(dishes.map((row) => row.id)).size }))
    .sort((a, b) => a.cuisine.localeCompare(b.cuisine));
}

/** The dishes this user can have. The rest are only counted, so nothing unsafe is suggested. Models sometimes send the name instead of the ID. */
export async function getMenu(db: Db, account: Account, restaurantId: string) {
  const [found] = await db.select().from(schema.restaurant).where(or(
    eq(schema.restaurant.id, restaurantId), and(eq(schema.restaurant.city, account.city), sql`lower(${schema.restaurant.name}) = ${restaurantId.trim().toLowerCase()}`),
  ));
  if (!found) throw new OrderingError("restaurant_not_found");
  const dishes = await db.select().from(schema.dish).where(eq(schema.dish.restaurantId, found.id)).orderBy(asc(schema.dish.id));
  const safe = dishes.filter((dish) => !safetyProblem(account, dish));
  return {
    restaurantId: found.id, name: found.name, city: found.city, cuisine: found.cuisine, rating: found.rating,
    isOpen: found.isOpen, deliversToYou: found.city === account.city,
    hiddenForDietOrAllergens: dishes.length - safe.length,
    dishes: safe.map(({ id, name, pricePaise, rating, vegType, jainFriendly, spiceLevel, allergens, prepMinutes }) =>
      ({ dishId: id, name, pricePaise, rating, vegType, jainFriendly, spiceLevel, listedAllergens: allergens, prepMinutes })),
  };
}
