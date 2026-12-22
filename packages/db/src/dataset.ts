import { MAX_PAISE } from "@twiggy/core/pricing";
import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { z } from "zod";
import * as schema from "./schema.ts";

const rating = z.number().min(0).max(5);

export const restaurantRow = z.strictObject({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating,
  open_hours: z.string().regex(/^\d\d:\d\d-\d\d:\d\d$/),
  is_open: z.boolean(),
  price_band: z.int().min(1).max(4),
});

export const dishRow = z.strictObject({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string(),
  name: z.string().min(1),
  veg_type: z.enum(schema.vegTypeEnum.enumValues),
  jain_friendly: z.boolean(),
  spice_level: z.int().min(0).max(5),
  allergens: z.array(z.enum(schema.allergenEnum.enumValues)),
  price: z.int().positive().max(MAX_PAISE / 100),
  prep_minutes: z.int().positive(),
  rating,
});

const uniqueIds = (rows: { id: string }[]) => new Set(rows.map((r) => r.id)).size === rows.length;

/** Rejects the whole dataset on any problem. Nothing is dropped or repaired. */
export function parseDataset(restaurantsJson: unknown, dishesJson: unknown) {
  const restaurants = z.array(restaurantRow).refine(uniqueIds, "duplicate restaurant id").parse(restaurantsJson);
  const dishes = z.array(dishRow).refine(uniqueIds, "duplicate dish id").parse(dishesJson);
  const known = new Set(restaurants.map((r) => r.id));
  const orphan = dishes.find((d) => !known.has(d.restaurant_id));
  if (orphan) throw new Error(`Dish ${orphan.id} refers to unknown restaurant ${orphan.restaurant_id}`);
  return {
    restaurants: restaurants.map(({ open_hours, is_open, price_band, ...r }) => ({
      ...r, openHours: open_hours, isOpen: is_open, priceBand: price_band,
    })),
    dishes: dishes.map(({ restaurant_id, veg_type, jain_friendly, spice_level, price, prep_minutes, ...d }) => ({
      ...d, restaurantId: restaurant_id, vegType: veg_type, jainFriendly: jain_friendly,
      spiceLevel: spice_level, pricePaise: price * 100, prepMinutes: prep_minutes,
    })),
  };
}

export type Dataset = ReturnType<typeof parseDataset>;
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/**
 * Inserts or updates by dataset ID in one transaction. Never deletes, and stops
 * if the catalogue holds IDs that are not in the dataset.
 */
export async function importDataset(db: Db, data: Dataset) {
  return db.transaction(async (tx) => {
    const { restaurant, dish } = schema;
    const existing = {
      restaurants: (await tx.select({ id: restaurant.id }).from(restaurant)).map((r) => r.id),
      dishes: (await tx.select({ id: dish.id }).from(dish)).map((d) => d.id),
    };
    const unknown = [
      ...existing.restaurants.filter((id) => !data.restaurants.some((r) => r.id === id)),
      ...existing.dishes.filter((id) => !data.dishes.some((d) => d.id === id)),
    ];
    if (unknown.length > 0) {
      throw new Error(`Catalogue has ${unknown.length} rows that are not in the dataset, e.g. ${unknown[0]}`);
    }

    await tx.insert(restaurant).values(data.restaurants).onConflictDoUpdate({
      target: restaurant.id,
      set: {
        name: sql`excluded.name`, city: sql`excluded.city`, cuisine: sql`excluded.cuisine`,
        description: sql`excluded.description`, lat: sql`excluded.lat`, lng: sql`excluded.lng`,
        rating: sql`excluded.rating`, openHours: sql`excluded.open_hours`,
        isOpen: sql`excluded.is_open`, priceBand: sql`excluded.price_band`,
      },
    });
    for (let i = 0; i < data.dishes.length; i += 500) {
      await tx.insert(dish).values(data.dishes.slice(i, i + 500)).onConflictDoUpdate({
        target: dish.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`, name: sql`excluded.name`,
          vegType: sql`excluded.veg_type`, jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`, allergens: sql`excluded.allergens`,
          pricePaise: sql`excluded.price_paise`, prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
        },
      });
    }
    return {
      restaurants: { inserted: data.restaurants.length - existing.restaurants.length, alreadyPresent: existing.restaurants.length },
      dishes: { inserted: data.dishes.length - existing.dishes.length, alreadyPresent: existing.dishes.length },
    };
  });
}
