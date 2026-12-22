import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { migrate as migrateServer } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/pglite";
import { migrate as migrateMemory } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./client.ts";
import type { Db } from "./dataset.ts";
import { changeCart, placeOrder, type OrderingErrorCode } from "./orders.ts";
import * as schema from "./schema.ts";

// In-memory PostgreSQL has one connection, so it runs simultaneous calls one after
// another. Real concurrency needs TEST_DATABASE_URL: an empty, disposable local database.
const serverUrl = process.env.TEST_DATABASE_URL;
const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
let db: Db;
let close: () => Promise<void>;

beforeAll(async () => {
  if (serverUrl) {
    if (!["localhost", "127.0.0.1"].includes(new URL(serverUrl).hostname)) throw new Error("TEST_DATABASE_URL must be local");
    const server = createDb(serverUrl);
    await migrateServer(server.db, { migrationsFolder });
    db = server.db;
    close = () => server.pool.end();
  } else {
    const client = new PGlite();
    const memory = drizzle(client, { schema });
    await migrateMemory(memory, { migrationsFolder });
    db = memory;
    close = () => client.close();
  }
  const place = { city: "Pune", cuisine: "x", description: "x", lat: 1, lng: 1, rating: 4, openHours: "10:00-23:00", isOpen: true, priceBand: 1 };
  await db.insert(schema.restaurant).values(["R1", "R2"].map((id) => ({ id, name: id, ...place })));
  const food = { vegType: "veg" as const, jainFriendly: false, spiceLevel: 0, allergens: [], rating: 4 };
  await db.insert(schema.dish).values([
    { id: "D1", restaurantId: "R1", name: "One", pricePaise: 10_000, prepMinutes: 10, ...food },
    { id: "D2", restaurantId: "R1", name: "Two", pricePaise: 5_000, prepMinutes: 25, ...food },
    { id: "D3", restaurantId: "R2", name: "Three", pricePaise: 7_000, prepMinutes: 5, ...food },
  ]);
});
afterAll(() => close());

let users = 0;
let userId: string;
let cartId: string;
type Confirmation = typeof schema.confirmation.$inferInsert;
const ago = (ms: number) => new Date(Date.now() - ms);
const items = [
  { dishId: "D2", name: "Two", unitPricePaise: 5_000, quantity: 1 },
  { dishId: "D1", name: "One", unitPricePaise: 10_000, quantity: 2 },
];

/** Every test gets its own user, with 2 x D1 and 1 x D2 in the cart: Rs 250, cart version 3. */
beforeEach(async () => {
  userId = `user-${++users}`;
  await newUser(userId, { pricingMode: "demo" });
  const [cart] = await db.insert(schema.cart).values({ userId }).returning();
  cartId = cart!.id;
  await add("D1", 2);
  await add("D2", 1);
});

async function newUser(id: string, profile: Partial<typeof schema.profile.$inferInsert> = {}) {
  await db.insert(schema.user).values({ id, name: id, email: `${id}@example.test` });
  await db.insert(schema.profile).values({ userId: id, diet: "veg", city: "Pune", ...profile });
}
const add = (dishId: string, quantity: number) => changeCart(db, { userId, cartId, change: { dishId, quantity } });
const cart = async () => (await db.select().from(schema.cart).where(eq(schema.cart.id, cartId)))[0]!;

/** Stands in for preview_order and the user's approval, which are not built yet. */
async function confirm(over: Partial<Confirmation> = {}) {
  const [row] = await db.insert(schema.confirmation).values({
    userId, cartId, cartVersion: 3, restaurantId: "R1", items, pricingMode: "demo", deliveryAddress: "1 Test Road",
    subtotalPaise: 25_000, feesPaise: 3_000, discountPaise: 1_000, payablePaise: 27_000,
    breakdown: {
      fees: [{ kind: "delivery", label: "Delivery", amountPaise: 2_000, simulated: true }, { kind: "tax", label: "Tax", amountPaise: 1_000, simulated: true }],
      discounts: [{ offerId: "o", code: "TEN", amountPaise: 1_000, simulated: true }], futureBenefits: [],
    },
    expiresAt: new Date(Date.now() + 300_000), approvedAt: ago(5_000), approvedVia: "web", ...over,
  }).returning();
  return row!.id;
}
const place = (confirmationId: string, over = {}) => placeOrder(db, { userId, confirmationId, travelMinutes: 15, ...over });

/** Refused with this code, and nothing was used up or ordered. */
async function refused(confirmationId: string, code: OrderingErrorCode, over = {}) {
  await expect(place(confirmationId, over)).rejects.toMatchObject({ name: "OrderingError", code });
  await nothingPlaced(confirmationId);
}
async function nothingPlaced(confirmationId: string) {
  const [row] = await db.select().from(schema.confirmation).where(eq(schema.confirmation.id, confirmationId));
  expect(row!.consumedAt).toBeNull();
  expect(await db.select().from(schema.order).where(eq(schema.order.userId, userId))).toEqual([]);
  expect((await cart()).status).toBe("active");
}

describe("changeCart", () => {
  it("increases the version on every change", async () => {
    expect((await cart()).version).toBe(3);
    expect((await add("D1", 5)).version).toBe(4);
    expect((await add("D2", 0)).version).toBe(5);
    expect(await db.select().from(schema.cartItem).where(eq(schema.cartItem.cartId, cartId)))
      .toEqual([{ cartId, dishId: "D1", restaurantId: "R1", quantity: 5 }]);
    expect(await changeCart(db, { userId, cartId, change: "clear" })).toMatchObject({ version: 6, restaurantId: "R1" });
    expect(await add("D3", 1)).toMatchObject({ version: 7, restaurantId: "R2" });
  });

  it("refuses bad changes and leaves the cart alone", async () => {
    await newUser(`${userId}-other`);
    await expect(add("D3", 1)).rejects.toMatchObject({ code: "different_restaurant" });
    await expect(add("D9", 1)).rejects.toMatchObject({ code: "dish_not_found" });
    for (const quantity of [-1, 1.5, 51, NaN]) await expect(add("D1", quantity)).rejects.toMatchObject({ code: "invalid_quantity" });
    await expect(changeCart(db, { userId: `${userId}-other`, cartId, change: "clear" })).rejects.toMatchObject({ code: "cart_not_found" });
    expect((await cart()).version).toBe(3);
  });
});

describe("placeOrder", () => {
  it("copies exactly what was approved", async () => {
    const id = await confirm();
    const [approved] = await db.select().from(schema.confirmation).where(eq(schema.confirmation.id, id));
    const order = await place(id);
    const copied = ["userId", "cartId", "cartVersion", "restaurantId", "pricingMode", "subtotalPaise", "feesPaise",
      "discountPaise", "payablePaise", "breakdown", "deliveryAddress"] as const;
    for (const field of copied) expect(order[field], field).toEqual(approved![field]);
    expect(order).toMatchObject({ confirmationId: id, prepMinutes: 25, travelMinutes: 15, cancelledAt: null });
    const lines = await db.select().from(schema.orderItem).where(eq(schema.orderItem.orderId, order.id)).orderBy(schema.orderItem.dishId);
    expect(lines).toEqual([items[1], items[0]].map((i) => ({ ...i, orderId: order.id, restaurantId: "R1" })));
    expect((await cart()).status).toBe("ordered");
    await expect(add("D1", 1)).rejects.toMatchObject({ code: "cart_not_found" });
  });

  it("returns the same order when repeated, even after expiry, but only to its owner", async () => {
    const id = await confirm();
    const first = await place(id);
    expect(await place(id)).toEqual(first);
    await db.update(schema.confirmation).set({ expiresAt: sql`${schema.confirmation.consumedAt} + interval '1 microsecond'` }).where(eq(schema.confirmation.id, id));
    await db.update(schema.restaurant).set({ isOpen: false }).where(eq(schema.restaurant.id, "R1"));
    try {
      expect(await place(id)).toEqual(first);
    } finally {
      await db.update(schema.restaurant).set({ isOpen: true }).where(eq(schema.restaurant.id, "R1"));
    }
    await newUser(`${userId}-other`);
    await expect(place(id, { userId: `${userId}-other` })).rejects.toMatchObject({ code: "confirmation_not_found" });
    expect(await db.select().from(schema.order).where(eq(schema.order.confirmationId, id))).toHaveLength(1);
  });

  it("refuses unknown, unapproved, expired and already used confirmations", async () => {
    await expect(place("00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ code: "confirmation_not_found" });
    await newUser(`${userId}-other`);
    await refused(await confirm(), "confirmation_not_found", { userId: `${userId}-other` });
    await refused(await confirm({ approvedAt: null, approvedVia: null }), "not_approved");
    await refused(await confirm({ expiresAt: ago(1) }), "confirmation_expired");
    await expect(place(await confirm({ consumedAt: ago(1_000) }))).rejects.toMatchObject({ code: "confirmation_used" });
  });

  it("needs the second approval above Rs 2,000", async () => {
    await add("D1", 20);
    const large = { cartVersion: 4, items: [items[0]!, { ...items[1]!, quantity: 20 }], subtotalPaise: 205_000, payablePaise: 207_000 };
    await refused(await confirm(large), "high_value_not_approved");
    expect(await place(await confirm({ ...large, highValueApprovedAt: ago(1_000) }))).toMatchObject({ payablePaise: 207_000 });
  });

  it("undoes everything when creating the order fails", async () => {
    const id = await confirm();
    await expect(place(id, { travelMinutes: 40_000 })).rejects.toThrow(); // too large for the column
    await nothingPlaced(id);
    expect(await place(id)).toMatchObject({ confirmationId: id });
  });

  it("refuses when the cart changed after the preview", async () => {
    const id = await confirm();
    await add("D1", 3);
    await refused(id, "cart_changed");
    await add("D1", 2); // the same contents again are still a newer version
    await refused(id, "cart_changed");
    await changeCart(db, { userId, cartId, change: "clear" });
    await refused(id, "cart_changed");
    await add("D3", 1);
    await refused(id, "cart_changed");
    await refused(await confirm({ cartVersion: (await cart()).version }), "cart_changed"); // the other restaurant
  });

  it("notices changed items even if the version was not increased", async () => {
    const id = await confirm();
    await db.update(schema.cartItem).set({ quantity: 9 }).where(eq(schema.cartItem.cartId, cartId));
    await refused(id, "cart_changed");
    await db.delete(schema.cartItem).where(eq(schema.cartItem.cartId, cartId));
    await refused(id, "cart_changed");
  });

  it("refuses when a price, a dish name or the restaurant's status changed after approval", async () => {
    const id = await confirm();
    const dish = (set: object) => db.update(schema.dish).set(set).where(eq(schema.dish.id, "D1"));
    const open = (isOpen: boolean) => db.update(schema.restaurant).set({ isOpen }).where(eq(schema.restaurant.id, "R1"));
    try {
      for (const pricePaise of [9_999, 10_001]) {
        await dish({ pricePaise });
        await refused(id, "price_changed");
      }
      await dish({ pricePaise: 10_000, name: "Other" });
      await refused(id, "price_changed");
      await dish({ name: "One" });
      await open(false);
      await refused(id, "restaurant_closed");
    } finally {
      await dish({ pricePaise: 10_000, name: "One" });
      await open(true);
    }
    expect(await place(id)).toMatchObject({ confirmationId: id });
  });

  const line = items[1]!;
  const breakdown = (fees: number[], discounts: number[]): Confirmation["breakdown"] => ({
    fees: fees.map((amountPaise) => ({ kind: "tax", label: "Tax", amountPaise, simulated: true })),
    discounts: discounts.map((amountPaise) => ({ offerId: "o", code: "o", amountPaise, simulated: true })), futureBenefits: [],
  });
  it.each<[string, Partial<Confirmation>, OrderingErrorCode]>([
    ["cart version", { cartVersion: 2 }, "cart_changed"],
    ["restaurant", { restaurantId: "R2" }, "cart_changed"],
    ["missing dish", { items: [line] }, "cart_changed"],
    ["extra dish", { items: [...items, { ...line, dishId: "D3" }] }, "cart_changed"],
    ["other dish", { items: [line, { ...items[0]!, dishId: "D3" }] }, "cart_changed"],
    ["repeated dish", { items: [line, line] }, "cart_changed"],
    ["quantity", { items: [items[0]!, { ...line, quantity: 1 }] }, "cart_changed"],
    ["item price", { items: [items[0]!, { ...line, unitPricePaise: 1 }] }, "price_changed"],
    ["item name", { items: [items[0]!, { ...line, name: "Other" }] }, "price_changed"],
    ["no items", { items: [] }, "invalid_snapshot"],
    ["subtotal", { subtotalPaise: 24_000, payablePaise: 26_000 }, "invalid_snapshot"],
    ["fee total", { feesPaise: 2_000, payablePaise: 26_000 }, "invalid_snapshot"],
    ["discount total", { discountPaise: 2_000, payablePaise: 26_000 }, "invalid_snapshot"],
    ["one fee", { breakdown: breakdown([2_000, 999], [1_000]) }, "invalid_snapshot"],
    ["one discount", { breakdown: breakdown([2_000, 1_000], [999]) }, "invalid_snapshot"],
    ["negative fee", { breakdown: breakdown([4_000, -1_000], [1_000]) }, "invalid_snapshot"],
    ["pricing mode", { pricingMode: "evaluator", feesPaise: 0, discountPaise: 0, payablePaise: 25_000, breakdown: breakdown([], []) }, "account_changed"],
  ])("refuses a snapshot with a changed %s", async (_field, over, code) => {
    await refused(await confirm(over), code);
  });

  it("holds evaluator accounts to their own budget", async () => {
    await db.update(schema.profile).set({ accountKind: "evaluator", pricingMode: "evaluator", defaultBudgetPaise: 40_000 }).where(eq(schema.profile.userId, userId));
    const plain = { pricingMode: "evaluator" as const, feesPaise: 0, discountPaise: 0, payablePaise: 25_000, breakdown: breakdown([], []) };
    await refused(await confirm(plain), "account_changed");
    await refused(await confirm({ ...plain, hardBudgetPaise: 90_000 }), "account_changed");
    expect(await place(await confirm({ ...plain, hardBudgetPaise: 40_000 }))).toMatchObject({ payablePaise: 25_000, feesPaise: 0 });
  });
});

describe(serverUrl ? "simultaneous calls" : "simultaneous calls (in memory they run in turn: not proof of concurrency)", () => {
  const settle = async (calls: Promise<unknown>[]) => {
    const results = await Promise.allSettled(calls);
    return {
      done: results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])),
      codes: results.flatMap((r) => (r.status === "rejected" ? [r.reason.code] : [])),
    };
  };
  const orders = () => db.select().from(schema.order).where(eq(schema.order.userId, userId));

  it("one confirmation used five times gives one order", async () => {
    const id = await confirm();
    const { done, codes } = await settle(Array.from({ length: 5 }, () => place(id)));
    expect(codes).toEqual([]);
    const [order] = await orders();
    expect(done).toEqual(Array.from({ length: 5 }, () => order));
    expect(await orders()).toHaveLength(1);
  });

  it("two confirmations of one cart give one order", async () => {
    const ids = [await confirm(), await confirm()];
    const { done, codes } = await settle(ids.map((id) => place(id)));
    expect(done).toHaveLength(1);
    expect(codes).toEqual(["cart_changed"]);
    expect(await orders()).toHaveLength(1);
  });

  it("a cart change and an order never both succeed", async () => {
    for (const orderFirst of [true, false]) {
      userId = `user-${++users}`;
      await newUser(userId, { pricingMode: "demo" });
      cartId = (await db.insert(schema.cart).values({ userId }).returning())[0]!.id;
      await add("D1", 2);
      await add("D2", 1);
      const id = await confirm();
      const { done, codes } = await settle(orderFirst ? [place(id), add("D1", 9)] : [add("D1", 9), place(id)]);
      expect(done).toHaveLength(1);
      expect([["cart_not_found"], ["cart_changed"]]).toContainEqual(codes);
      expect(await orders()).toHaveLength(codes[0] === "cart_not_found" ? 1 : 0);
    }
  });

  it("simultaneous cart changes each count", async () => {
    const { codes } = await settle([1, 2, 3, 4].map((n) => add("D1", n)));
    expect(codes).toEqual([]);
    expect((await cart()).version).toBe(7);
  });
});
