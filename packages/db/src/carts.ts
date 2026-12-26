import { safetyProblem } from "@twiggy/core/policy";
import { bestQuote } from "@twiggy/core/pricing";
import { and, asc, eq } from "drizzle-orm";
import { hardBudget, type Account } from "./accounts.ts";
import type { Db } from "./dataset.ts";
import { changeCart, OrderingError } from "./orders.ts";
import * as schema from "./schema.ts";

async function activeCart(db: Db, userId: string) {
  const mine = and(eq(schema.cart.userId, userId), eq(schema.cart.status, "active"));
  const [existing] = await db.select().from(schema.cart).where(mine);
  if (existing) return existing;
  // Two first requests at once: the unique index keeps one cart, and both read it.
  await db.insert(schema.cart).values({ userId }).onConflictDoNothing();
  const [created] = await db.select().from(schema.cart).where(mine);
  if (!created) throw new OrderingError("cart_not_found");
  return created;
}

/** Prices and checks the cart as it is now. Changes nothing. */
export async function describeCart(db: Db, account: Account, cart: typeof schema.cart.$inferSelect) {
  const { cartItem, dish, feeRule, restaurant } = schema;
  const lines = await db.select({ quantity: cartItem.quantity, dish }).from(cartItem)
    .innerJoin(dish, eq(dish.id, cartItem.dishId)).where(eq(cartItem.cartId, cart.id)).orderBy(asc(dish.id));
  const [seller] = lines.length > 0 ? await db.select().from(restaurant).where(eq(restaurant.id, lines[0]!.dish.restaurantId)) : [];
  // Only demo accounts pay fees, and those are simulated (TD-23). Offers come later.
  const fees = account.pricingMode === "demo" && seller
    ? await db.select({ kind: feeRule.kind, label: feeRule.label, amountPaise: feeRule.amountPaise, source: feeRule.source }).from(feeRule).where(eq(feeRule.active, true)) : [];
  const quote = bestQuote({
    pricingMode: account.pricingMode,
    subtotalPaise: lines.reduce((sum, l) => sum + l.dish.pricePaise * l.quantity, 0),
    fees: fees.map(({ kind, amountPaise }) => ({ kind, amountPaise })),
  });
  const unsafe = lines.flatMap(({ dish: d }) => {
    const problem = safetyProblem(account, d);
    return problem ? [{ dishId: d.id, name: d.name, ...problem }] : [];
  });
  return { cart, lines, seller, quote, unsafe, breakdown: {
    fees: fees.map(({ source, ...fee }) => ({ ...fee, simulated: source === "simulated" })), discounts: [], futureBenefits: [],
  } };
}

export function cartView(account: Account, { cart, lines, seller, quote, unsafe }: Awaited<ReturnType<typeof describeCart>>) {
  const budgetPaise = account.defaultBudgetPaise;
  return {
    cartId: cart.id, version: cart.version,
    restaurant: seller ? { restaurantId: seller.id, name: seller.name, isOpen: seller.isOpen } : null,
    items: lines.map(({ dish: d, quantity }) => ({
      dishId: d.id, name: d.name, quantity, unitPricePaise: d.pricePaise, linePricePaise: d.pricePaise * quantity, listedAllergens: d.allergens,
    })),
    subtotalPaise: quote.subtotalPaise, feesPaise: quote.feesPaise, discountPaise: quote.discountPaise, totalPaise: quote.payablePaise,
    budget: budgetPaise === null ? null : {
      limitPaise: budgetPaise, isHardLimit: hardBudget(account) !== null, overByPaise: Math.max(0, quote.payablePaise - budgetPaise),
    },
    needsExtraConfirmation: quote.payablePaise > schema.HIGH_VALUE_PAISE,
    unsafeItems: unsafe,
  };
}

export async function viewCart(db: Db, account: Account) {
  return cartView(account, await describeCart(db, account, await activeCart(db, account.userId)));
}

/** Makes every earlier preview of the cart useless, without changing what is in it: changeCart always raises the version. */
export async function voidPreviews(db: Db, userId: string): Promise<void> {
  const [cart] = await db.select({ id: schema.cart.id }).from(schema.cart).where(and(eq(schema.cart.userId, userId), eq(schema.cart.status, "active")));
  if (cart) await changeCart(db, { userId, cartId: cart.id, change: { dishId: "", quantity: 0 } });
}

/** Checks the dish against the user's rules before the cart can change. */
export async function addToCart(db: Db, account: Account, input: { dishId: string; quantity: number; increase: boolean; replaceCart: boolean }) {
  const [found] = await db.select({ dish: schema.dish, seller: schema.restaurant }).from(schema.dish)
    .innerJoin(schema.restaurant, eq(schema.restaurant.id, schema.dish.restaurantId)).where(eq(schema.dish.id, input.dishId));
  if (!found) throw new OrderingError("dish_not_found");
  // Removing a dish is always allowed, even if it is no longer a valid choice.
  if (input.quantity > 0) {
    const problem = safetyProblem(account, found.dish);
    if (problem) throw new OrderingError("unsafe_dish", { dish: found.dish.name, ...problem });
    if (found.seller.city !== account.city) throw new OrderingError("wrong_city", { restaurantCity: found.seller.city, yourCity: account.city });
    if (!found.seller.isOpen) throw new OrderingError("restaurant_closed", { restaurant: found.seller.name });
  }
  const cart = await activeCart(db, account.userId);
  const changed = await changeCart(db, { userId: account.userId, cartId: cart.id, change: input });
  return cartView(account, await describeCart(db, account, changed));
}
