import { ORDER_STATUSES } from "@twiggy/core/orders";
import { z } from "zod";

/**
 * What each tool returns, published as its MCP output schema. Every amount comes twice: in rupees, and "_paise" as an
 * exact integer. Extra fields are allowed, so that adding one never breaks a client.
 */
const o = z.looseObject;
const money = <K extends string>(...keys: K[]) => Object.fromEntries(keys.flatMap((k) => [[k, z.number()], [`${k}_paise`, z.int()]])) as Record<K | `${K}_paise`, z.ZodNumber>;
const allergens = z.array(z.string()).describe("Empty means none listed, not allergen-free.");

const dish = {
  dish_id: z.string(), name: z.string(), ...money("price"), rating: z.number(),
  veg_type: z.enum(["veg", "egg", "nonveg"]), spice_level: z.int(), listed_allergens: allergens,
};
export const searchOutput = o({
  city: z.string(),
  exact_match: z.boolean().describe("False: the results are only similar to the request."),
  closed_matches: z.array(z.string()), available_cuisines: z.array(z.string()),
  restaurants: z.array(o({
    restaurant_id: z.string(), name: z.string(), cuisine: z.string(), rating: z.number(), matching_dishes: z.int(),
    dishes: z.array(o({ ...dish, delivery_minutes: z.int() })),
  })),
});
export const menuOutput = o({
  restaurant_id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), rating: z.number(),
  is_open: z.boolean(), delivers_to_you: z.boolean(), hidden_for_diet_or_allergens: z.int(),
  dishes: z.array(o({ ...dish, jain_friendly: z.boolean(), prep_minutes: z.int() })),
});
export const cartOutput = o({
  cart_id: z.string(), version: z.int(),
  restaurant: o({ restaurant_id: z.string(), name: z.string(), is_open: z.boolean() }).nullable(),
  items: z.array(o({ dish_id: z.string(), name: z.string(), quantity: z.int(), ...money("unit_price", "line_price"), listed_allergens: allergens })),
  ...money("subtotal", "fees", "discount", "total"),
  budget: o({ ...money("limit", "over_by"), is_hard_limit: z.boolean() }).nullable(),
  needs_extra_confirmation: z.boolean().describe("Above Rs 2,000: the user must say yes twice."),
  unsafe_items: z.array(o({ dish_id: z.string(), name: z.string() })),
});
export const previewOutput = cartOutput.extend({
  confirmation_id: z.string().describe("For place_order. Single use."), expires_at: z.string(),
  delivery_address: z.string(), delivery_minutes: z.int(),
});
export const orderOutput = o({
  order_id: z.string(), status: z.enum([...ORDER_STATUSES, "CANCELLED"]), restaurant: z.string(),
  items: z.array(o({ dish_id: z.string(), name: z.string(), quantity: z.int(), ...money("unit_price") })),
  ...money("total"), delivery_address: z.string().nullable(), placed_at: z.string(), can_cancel: z.boolean(),
  minutes_until_delivery: z.int().nullable(),
});
