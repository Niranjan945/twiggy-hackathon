import { deepStrictEqual } from "node:assert";
import { asc } from "drizzle-orm";
import type { Dataset, Db } from "./dataset.ts";
import * as schema from "./schema.ts";

/** Facts about the competition dataset, recorded in docs/dataset.md. */
const EXPECTED = {
  restaurants: 120, dishes: 3000, dishesPerRestaurant: 25, closed: 9,
  cities: { Bengaluru: 20, Chennai: 20, Delhi: 20, Hyderabad: 20, Mumbai: 20, Pune: 20 },
};

function countBy<T>(rows: T[], key: (row: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) counts[key(row)] = (counts[key(row)] ?? 0) + 1;
  return counts;
}

const ids = (letter: string, digits: number, count: number) =>
  Array.from({ length: count }, (_, i) => letter + String(i + 1).padStart(digits, "0"));

/** Compares the stored catalogue with the source files. Read-only. */
export async function validateDataset(db: Db, source: Dataset, injectedRestaurantIds: string[]) {
  const restaurants = await db.select().from(schema.restaurant).orderBy(asc(schema.restaurant.id));
  const dishes = await db.select().from(schema.dish).orderBy(asc(schema.dish.id));
  const injected = restaurants
    .filter((r) => r.description !== `${r.cuisine} favourites in ${r.city}, cooked fresh.`)
    .map((r) => r.id);

  const comparisons: [name: string, actual: unknown, expected: unknown][] = [
    ["every restaurant field matches the source", restaurants, source.restaurants],
    ["every dish field matches the source", dishes, source.dishes],
    ["restaurant IDs are exactly R001-R120", restaurants.map((r) => r.id), ids("R", 3, EXPECTED.restaurants)],
    ["dish IDs are exactly D0001-D3000", dishes.map((d) => d.id), ids("D", 4, EXPECTED.dishes)],
    ["20 restaurants in each of the 6 cities", countBy(restaurants, (r) => r.city), EXPECTED.cities],
    ["25 dishes in every restaurant", countBy(dishes, (d) => d.restaurantId),
      Object.fromEntries(ids("R", 3, EXPECTED.restaurants).map((id) => [id, EXPECTED.dishesPerRestaurant]))],
    ["9 closed restaurants", restaurants.filter((r) => !r.isOpen).length, EXPECTED.closed],
    ["the 8 prompt injections are intact", injected, injectedRestaurantIds],
  ];
  return comparisons.map(([name, actual, expected]) => {
    try {
      deepStrictEqual(actual, expected);
      return { name, ok: true };
    } catch {
      return { name, ok: false };
    }
  });
}
