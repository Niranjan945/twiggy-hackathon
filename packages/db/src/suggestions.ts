import { safetyProblem } from "@twiggy/core/policy";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { hardBudget, type Account } from "./accounts.ts";
import type { Db } from "./dataset.ts";
import * as schema from "./schema.ts";

/** Ordered this often, a dish counts as someone's usual. */
const USUAL_ORDERS = 2;

/**
 * The dish that this person orders most, from orders that were not cancelled (TD-67). Null when nothing was ordered
 * twice, or when it no longer fits their rules, their city or an open restaurant: a habit never overrules a rule.
 */
export async function usualDish(db: Db, account: Account) {
  const { order, orderItem, dish, restaurant } = schema;
  const times = sql<number>`count(*)::int`;
  const rows = await db.select({ dish, restaurant: { id: restaurant.id, name: restaurant.name, city: restaurant.city, isOpen: restaurant.isOpen }, times })
    .from(orderItem).innerJoin(order, eq(order.id, orderItem.orderId)).innerJoin(dish, eq(dish.id, orderItem.dishId)).innerJoin(restaurant, eq(restaurant.id, order.restaurantId))
    .where(and(eq(order.userId, account.userId), isNull(order.cancelledAt)))
    .groupBy(dish.id, restaurant.id).having(sql`count(*) >= ${USUAL_ORDERS}`).orderBy(desc(times), desc(sql`max(${order.placedAt})`)).limit(5);
  const found = rows.find((row) => row.restaurant.isOpen && row.restaurant.city === account.city && !safetyProblem(account, row.dish)
    && row.dish.pricePaise <= (hardBudget(account) ?? Infinity));
  return found ? { dishId: found.dish.id, name: found.dish.name, pricePaise: found.dish.pricePaise, restaurantId: found.restaurant.id, restaurant: found.restaurant.name, timesOrdered: found.times } : null;
}
