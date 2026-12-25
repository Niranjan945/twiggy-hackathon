import { canCancel, deliveryMinutes, statusAfter, travelMinutes, type OrderStatus } from "@twiggy/core/orders";
import { and, asc, desc, eq, gt, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { hardBudget, type Account } from "./accounts.ts";
import { cartView, describeCart } from "./carts.ts";
import { deliveryPlace } from "./catalogue.ts";
import type { Db } from "./dataset.ts";
import { OrderingError, placeOrder } from "./orders.ts";
import * as schema from "./schema.ts";

const CONFIRMATION_MINUTES = 10;

/**
 * Checks everything and freezes the exact order as a confirmation. This places
 * no order and is not an approval. The delivery address comes only from the
 * saved profile, so no text or tool argument can redirect an order.
 */
export async function previewOrder(db: Db, account: Account, input: { maxTotalPaise?: number } = {}) {
  const place = await deliveryPlace(db, account);
  return db.transaction(async (tx) => {
    const [cart] = await tx.select().from(schema.cart)
      .where(and(eq(schema.cart.userId, account.userId), eq(schema.cart.status, "active"))).for("update");
    if (!cart) throw new OrderingError("cart_empty");
    const described = await describeCart(tx, account, cart);
    const { lines, seller, quote, unsafe, breakdown } = described;
    if (!seller) throw new OrderingError("cart_empty");
    if (unsafe.length > 0) throw new OrderingError("unsafe_dish", { items: unsafe });
    if (seller.city !== account.city) throw new OrderingError("wrong_city", { restaurantCity: seller.city, yourCity: account.city });
    if (!seller.isOpen) throw new OrderingError("restaurant_closed", { restaurant: seller.name });

    const needsExtraConfirmation = quote.payablePaise > schema.HIGH_VALUE_PAISE;
    const limit = Math.min(hardBudget(account) ?? Infinity, input.maxTotalPaise ?? Infinity);
    if (quote.payablePaise > limit) {
      throw new OrderingError("over_budget", { totalPaise: quote.payablePaise, limitPaise: limit, overByPaise: quote.payablePaise - limit, needsExtraConfirmation });
    }

    const [saved] = await tx.insert(schema.confirmation).values({
      userId: account.userId, cartId: cart.id, cartVersion: cart.version, restaurantId: seller.id, deliveryAddress: place.label,
      items: lines.map(({ dish, quantity }) => ({ dishId: dish.id, name: dish.name, unitPricePaise: dish.pricePaise, quantity })),
      pricingMode: account.pricingMode, subtotalPaise: quote.subtotalPaise, feesPaise: quote.feesPaise,
      discountPaise: quote.discountPaise, payablePaise: quote.payablePaise, breakdown,
      // placeOrder compares an evaluator's confirmation with their own budget, so store exactly that.
      hardBudgetPaise: hardBudget(account) ?? input.maxTotalPaise ?? null,
      expiresAt: sql`clock_timestamp() + make_interval(mins => ${CONFIRMATION_MINUTES})`,
    }).returning();
    return {
      confirmationId: saved!.id, expiresAt: saved!.expiresAt.toISOString(), deliveryAddress: place.label,
      deliveryMinutes: deliveryMinutes({ prepMinutes: Math.max(...lines.map((l) => l.dish.prepMinutes)), travelMinutes: travelMinutes(seller, place) }),
      ...cartView(account, described),
    };
  });
}

/** What a confirmation still needs, for asking the person. Null if it is unknown or belongs to someone else. */
export async function reviewConfirmation(db: Db, userId: string, confirmationId: string) {
  const { confirmation: c, restaurant } = schema;
  const [found] = await db.select({
    items: c.items, payablePaise: c.payablePaise, deliveryAddress: c.deliveryAddress, restaurant: restaurant.name,
    approvedAt: c.approvedAt, highValueApprovedAt: c.highValueApprovedAt,
    open: sql<boolean>`${c.consumedAt} is null and ${c.expiresAt} > clock_timestamp()`,
  }).from(c).innerJoin(restaurant, eq(restaurant.id, c.restaurantId)).where(and(eq(c.id, confirmationId), eq(c.userId, userId)));
  if (!found) return null;
  const { open, approvedAt, highValueApprovedAt, ...shown } = found;
  return {
    ...shown,
    // Nothing to ask for a used or expired confirmation: placeOrder gives the right answer.
    needsApproval: open && !approvedAt,
    needsHighValueApproval: open && found.payablePaise > schema.HIGH_VALUE_PAISE && !highValueApprovedAt,
  };
}

/**
 * Records the user's own approval. Returns false if there is nothing left to
 * approve. Never call this because a model says the user agreed (TD-24, TD-43).
 */
export async function approveConfirmation(db: Db, input: { userId: string; confirmationId: string; via: "web" | "mcp_client"; highValue: boolean }) {
  const { confirmation: c } = schema;
  const approved = await db.update(c).set({
    approvedAt: sql`coalesce(${c.approvedAt}, clock_timestamp())`,
    approvedVia: sql`coalesce(${c.approvedVia}, ${input.via}::approval_method)`,
    ...(input.highValue && { highValueApprovedAt: sql`coalesce(${c.highValueApprovedAt}, clock_timestamp())` }),
  }).where(and(eq(c.id, input.confirmationId), eq(c.userId, input.userId), isNull(c.consumedAt), gt(c.expiresAt, sql`clock_timestamp()`)))
    .returning({ id: c.id });
  return approved.length === 1;
}

/**
 * Whether an earlier preview of exactly this cart was already approved before this one was made. An app that cannot
 * ask its user twice proves the second yes above Rs 2,000 this way. Repeating a call with one ID never counts as two.
 */
export async function approvedBefore(db: Db, userId: string, confirmationId: string): Promise<boolean> {
  const { confirmation: c } = schema;
  const [now] = await db.select().from(c).where(and(eq(c.id, confirmationId), eq(c.userId, userId)));
  if (!now) return false;
  const [first] = await db.select({ id: c.id }).from(c).where(and(
    eq(c.userId, userId), eq(c.cartId, now.cartId), eq(c.cartVersion, now.cartVersion), eq(c.payablePaise, now.payablePaise),
    ne(c.id, now.id), isNotNull(c.approvedAt), sql`${c.approvedAt} < (select created_at from confirmation where id = ${now.id})`,
  )).limit(1);
  return first !== undefined;
}

/** Places the order for a confirmation whose approval is already saved. This never approves anything itself. */
export async function submitOrder(db: Db, account: Account, confirmationId: string, speed = 1) {
  const { userId } = account;
  const [seller] = await db.select({ lat: schema.restaurant.lat, lng: schema.restaurant.lng }).from(schema.confirmation)
    .innerJoin(schema.restaurant, eq(schema.restaurant.id, schema.confirmation.restaurantId))
    .where(and(eq(schema.confirmation.id, confirmationId), eq(schema.confirmation.userId, userId)));
  if (!seller) throw new OrderingError("confirmation_not_found");
  const placed = await placeOrder(db, { userId, confirmationId, travelMinutes: travelMinutes(seller, await deliveryPlace(db, account)) });
  return trackOrder(db, account, placed.id, speed);
}

const elapsedMinutes = sql<number>`(extract(epoch from clock_timestamp() - ${schema.order.placedAt}) / 60)::float8`;
const mine = (account: Account, orderId?: string) =>
  and(eq(schema.order.userId, account.userId), orderId === undefined ? undefined : eq(schema.order.id, orderId));

const statusOf = (order: typeof schema.order.$inferSelect, minutes: number): OrderStatus =>
  (order.cancelledAt ? "CANCELLED" : statusAfter(minutes, order));

/** Without an ID, the latest order. A speed above 1 makes the simulator run faster than real time. */
export async function trackOrder(db: Db, account: Account, orderId?: string, speed = 1) {
  const [found] = await db.select({ order: schema.order, seller: schema.restaurant.name, elapsed: elapsedMinutes }).from(schema.order)
    .innerJoin(schema.restaurant, eq(schema.restaurant.id, schema.order.restaurantId))
    .where(mine(account, orderId)).orderBy(desc(schema.order.placedAt)).limit(1);
  if (!found) throw new OrderingError("order_not_found");
  const { order, seller, elapsed } = found;
  const items = await db.select({ dishId: schema.orderItem.dishId, name: schema.orderItem.name, quantity: schema.orderItem.quantity, unitPricePaise: schema.orderItem.unitPricePaise })
    .from(schema.orderItem).where(eq(schema.orderItem.orderId, order.id)).orderBy(asc(schema.orderItem.dishId));
  const status = statusOf(order, elapsed * speed);
  return {
    orderId: order.id, status, restaurant: seller, items, totalPaise: order.payablePaise, deliveryAddress: order.deliveryAddress,
    placedAt: order.placedAt.toISOString(), canCancel: canCancel(status),
    minutesUntilDelivery: status === "CANCELLED" ? null : Math.max(0, Math.ceil((deliveryMinutes(order) - elapsed * speed) / speed)),
  };
}

/** Allowed until the restaurant starts cooking. Cancelling twice gives the same answer. */
export async function cancelOrder(db: Db, account: Account, orderId: string, speed = 1) {
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ order: schema.order, elapsed: elapsedMinutes }).from(schema.order).where(mine(account, orderId)).for("update");
    if (!found) throw new OrderingError("order_not_found");
    const status = statusOf(found.order, found.elapsed * speed);
    if (status === "CANCELLED") return;
    if (!canCancel(status)) throw new OrderingError("cannot_cancel", { status });
    await tx.update(schema.order).set({ cancelledAt: sql`clock_timestamp()` }).where(eq(schema.order.id, orderId));
  });
  return trackOrder(db, account, orderId, speed);
}
