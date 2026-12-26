import { safetyProblem } from "@twiggy/core/policy";
import { FEE_KINDS, MAX_PAISE } from "@twiggy/core/pricing";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./dataset.ts";
import * as schema from "./schema.ts";

export type OrderingErrorCode =
  | "cart_not_found" | "dish_not_found" | "invalid_quantity" | "different_restaurant"
  | "confirmation_not_found" | "not_approved" | "high_value_not_approved" | "confirmation_expired" | "confirmation_used"
  | "cart_changed" | "account_changed" | "price_changed" | "restaurant_closed" | "invalid_snapshot" | "invalid_travel_minutes"
  | "unsafe_dish" | "restaurant_not_found" | "wrong_city" | "cart_empty" | "over_budget" | "order_not_found" | "cannot_cancel" | "allergen_not_saved"
  | "group_not_found" | "group_not_joined" | "group_closed" | "group_full" | "group_not_host" | "group_empty" | "not_for_group";

/** An expected refusal. Nothing was changed. */
export class OrderingError extends Error {
  readonly code: OrderingErrorCode;
  /** Facts that help explain the refusal, such as the amount over budget. */
  readonly details: Record<string, unknown>;
  constructor(code: OrderingErrorCode, details: Record<string, unknown> = {}) {
    super(code);
    this.name = "OrderingError";
    this.code = code;
    this.details = details;
  }
}

/**
 * Sets the quantity of a dish; 0 removes it. "increase" adds to the quantity
 * already there. "replaceCart" empties the cart first, in the same transaction.
 */
export type CartChange = { dishId: string; quantity: number; increase?: boolean; replaceCart?: boolean } | "clear";

/**
 * The only way to change a cart. It locks the cart and increases its version,
 * which makes every earlier confirmation stale. An empty cart takes the
 * restaurant of the first dish added.
 */
export async function changeCart(db: Db, input: { userId: string; cartId: string; change: CartChange }) {
  const { userId, cartId, change } = input;
  const { cart, cartItem, dish } = schema;
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(cart)
      .where(and(eq(cart.id, cartId), eq(cart.userId, userId), eq(cart.status, "active"))).for("update");
    if (!current) throw new OrderingError("cart_not_found");
    let { restaurantId } = current;

    if (change === "clear") {
      await tx.delete(cartItem).where(eq(cartItem.cartId, cartId));
    } else if (change.quantity === 0) {
      await tx.delete(cartItem).where(and(eq(cartItem.cartId, cartId), eq(cartItem.dishId, change.dishId)));
    } else {
      const { dishId, increase, replaceCart } = change;
      if (replaceCart) await tx.delete(cartItem).where(eq(cartItem.cartId, cartId));
      const [line] = increase
        ? await tx.select().from(cartItem).where(and(eq(cartItem.cartId, cartId), eq(cartItem.dishId, dishId))) : [];
      const quantity = change.quantity + (line?.quantity ?? 0);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) throw new OrderingError("invalid_quantity");
      const [added] = await tx.select().from(dish).where(eq(dish.id, dishId));
      if (!added) throw new OrderingError("dish_not_found");
      if (added.restaurantId !== restaurantId) {
        const [item] = await tx.select().from(cartItem).where(eq(cartItem.cartId, cartId)).limit(1);
        if (item) throw new OrderingError("different_restaurant");
        restaurantId = added.restaurantId;
        await tx.update(cart).set({ restaurantId }).where(eq(cart.id, cartId));
      }
      await tx.insert(cartItem).values({ cartId, dishId, restaurantId, quantity })
        .onConflictDoUpdate({ target: [cartItem.cartId, cartItem.dishId], set: { quantity } });
    }

    const [changed] = await tx.update(cart).set({ version: sql`${cart.version} + 1`, updatedAt: sql`now()` })
      .where(eq(cart.id, cartId)).returning();
    return changed!;
  });
}

const paise = z.int().min(0).max(MAX_PAISE);
const snapshotSchema = z.object({
  items: z.array(z.object({ dishId: z.string(), name: z.string(), unitPricePaise: paise, quantity: z.int().min(1).max(50) })).min(1),
  breakdown: z.object({
    fees: z.array(z.object({ kind: z.enum(FEE_KINDS), amountPaise: paise })),
    discounts: z.array(z.object({ amountPaise: paise })),
  }),
});

const total = (rows: { amountPaise: number }[]) => rows.reduce((sum, r) => sum + r.amountPaise, 0);
const byDish = (a: { dishId: string }, b: { dishId: string }) => (a.dishId < b.dishId ? -1 : 1);

/**
 * Creates the order for an approved confirmation, in one transaction. The order
 * is copied from the confirmation, so callers cannot supply items or prices.
 * If the cart, a price or the restaurant changed after approval, it refuses and
 * a new preview is needed. Repeating a successful call returns the same order.
 *
 * travelMinutes is the server's estimate in whole minutes, used only for tracking. Diet and
 * allergens are checked again here, in case the profile changed after the preview.
 */
export async function placeOrder(db: Db, input: { userId: string; confirmationId: string; travelMinutes: number }) {
  const { userId, confirmationId, travelMinutes } = input;
  const { cart, cartItem, confirmation, dish, order, orderItem, profile, restaurant } = schema;
  if (!Number.isInteger(travelMinutes) || travelMinutes < 0 || travelMinutes > schema.MAX_TRAVEL_MINUTES) {
    throw new OrderingError("invalid_travel_minutes");
  }
  return db.transaction(async (tx) => {
    // Another user's confirmation looks the same as a missing one.
    const [approved] = await tx.select().from(confirmation)
      .where(and(eq(confirmation.id, confirmationId), eq(confirmation.userId, userId))).for("update");
    if (!approved) throw new OrderingError("confirmation_not_found");

    if (approved.consumedAt) {
      const [existing] = await tx.select().from(order).where(and(eq(order.confirmationId, confirmationId), eq(order.userId, userId)));
      if (!existing) throw new OrderingError("confirmation_used");
      return existing;
    }
    // clock_timestamp(), not now(): now() is fixed before any wait for the lock above.
    const [clock] = await tx.select({ expired: sql<boolean>`${confirmation.expiresAt} <= clock_timestamp()` })
      .from(confirmation).where(eq(confirmation.id, confirmationId));
    if (clock!.expired) throw new OrderingError("confirmation_expired");
    if (!approved.approvedAt) throw new OrderingError("not_approved");
    if (approved.payablePaise > schema.HIGH_VALUE_PAISE && !approved.highValueApprovedAt) throw new OrderingError("high_value_not_approved");

    // Same lock as changeCart, so the cart cannot change until this finishes.
    const [current] = await tx.select().from(cart).where(eq(cart.id, approved.cartId)).for("update");
    if (current?.status !== "active" || current.version !== approved.cartVersion || current.restaurantId !== approved.restaurantId) {
      throw new OrderingError("cart_changed");
    }

    const [account] = await tx.select().from(profile).where(eq(profile.userId, userId)).for("share");
    if (account?.pricingMode !== approved.pricingMode) throw new OrderingError("account_changed");
    // Without a saved budget (TD-46) there is only the limit stated for this order, which the database checks.
    if (account.accountKind === "evaluator" && account.defaultBudgetPaise !== null && approved.hardBudgetPaise !== account.defaultBudgetPaise) {
      throw new OrderingError("account_changed");
    }

    // From here until commit, nobody can change this restaurant or these dishes. A function owned by the
    // database owner takes the locks, because the app's login may only read them (0004_keep_order_history.sql).
    await tx.execute(sql`select lock_catalogue_for_cart(${approved.cartId}::uuid)`);
    const [seller] = await tx.select().from(restaurant).where(eq(restaurant.id, approved.restaurantId));
    if (!seller?.isOpen) throw new OrderingError("restaurant_closed");

    const snapshot = snapshotSchema.safeParse(approved);
    if (!snapshot.success) throw new OrderingError("invalid_snapshot");
    const items = snapshot.data.items.sort(byDish);
    const { fees, discounts } = snapshot.data.breakdown;

    const lines = (await tx.select({ dishId: dish.id, name: dish.name, unitPricePaise: dish.pricePaise, quantity: cartItem.quantity, prepMinutes: dish.prepMinutes,
      vegType: dish.vegType, jainFriendly: dish.jainFriendly, allergens: dish.allergens })
      .from(cartItem).innerJoin(dish, eq(dish.id, cartItem.dishId))
      .where(eq(cartItem.cartId, approved.cartId))).sort(byDish);
    if (lines.length !== items.length || lines.some((l, i) => l.dishId !== items[i]!.dishId || l.quantity !== items[i]!.quantity)) {
      throw new OrderingError("cart_changed");
    }
    if (lines.some((l, i) => l.unitPricePaise !== items[i]!.unitPricePaise || l.name !== items[i]!.name)) {
      throw new OrderingError("price_changed");
    }
    if (lines.some((l) => safetyProblem(account, l))) throw new OrderingError("unsafe_dish");
    if (lines.reduce((sum, l) => sum + l.unitPricePaise * l.quantity, 0) !== approved.subtotalPaise
      || total(fees) !== approved.feesPaise || total(discounts) !== approved.discountPaise) {
      throw new OrderingError("invalid_snapshot");
    }

    await tx.update(confirmation).set({ consumedAt: sql`clock_timestamp()` }).where(eq(confirmation.id, confirmationId));
    const [placed] = await tx.insert(order).values({
      userId, confirmationId,
      cartId: approved.cartId, cartVersion: approved.cartVersion, restaurantId: approved.restaurantId,
      pricingMode: approved.pricingMode, subtotalPaise: approved.subtotalPaise, feesPaise: approved.feesPaise,
      discountPaise: approved.discountPaise, payablePaise: approved.payablePaise, breakdown: approved.breakdown,
      deliveryAddress: approved.deliveryAddress,
      prepMinutes: Math.max(...lines.map((l) => l.prepMinutes)), travelMinutes,
      // Read back in SQL, because a JavaScript date would lose the microseconds.
      placedAt: sql`(select ${confirmation.consumedAt} from ${confirmation} where ${confirmation.id} = ${confirmationId})`,
    }).returning();
    await tx.insert(orderItem).values(items.map((item) => ({ ...item, orderId: placed!.id, restaurantId: approved.restaurantId })));
    await tx.update(cart).set({ status: "ordered", updatedAt: sql`now()` }).where(eq(cart.id, approved.cartId));
    return placed!;
  });
}
