import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import { migrate as migrateServer } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/pglite";
import { migrate as migrateMemory } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./client.ts";
import type { Db } from "./dataset.ts";
import { changeCart, placeOrder, type OrderingErrorCode } from "./orders.ts";
import * as schema from "./schema.ts";
import { newDatabase } from "./testing.ts";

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
    const client = newDatabase();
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
    { id: "D4", restaurantId: "R1", name: "Four", pricePaise: 100, prepMinutes: 5, ...food },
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
async function newCart() {
  userId = `user-${++users}`;
  await newUser(userId, { pricingMode: "demo" });
  const [cart] = await db.insert(schema.cart).values({ userId }).returning();
  cartId = cart!.id;
  await add("D1", 2);
  await add("D2", 1);
}
beforeEach(newCart);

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
    const ofConfirmation = eq(schema.confirmation.id, id);
    await db.update(schema.confirmation).set({ expiresAt: sql`clock_timestamp() + interval '1 second'` }).where(ofConfirmation);
    const first = await place(id);
    expect(await place(id)).toEqual(first);
    await db.execute(sql`select pg_sleep(1.1)`);
    const [row] = await db.select({ expired: sql<boolean>`${schema.confirmation.expiresAt} < clock_timestamp()` }).from(schema.confirmation).where(ofConfirmation);
    expect(row!.expired).toBe(true);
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
    await db.execute(sql`alter table "order" add constraint fail_here check (travel_minutes <> 77)`);
    try {
      await expect(place(id, { travelMinutes: 77 })).rejects.toMatchObject({ cause: { constraint: "fail_here" } });
    } finally {
      await db.execute(sql`alter table "order" drop constraint fail_here`);
    }
    await nothingPlaced(id);
    expect(await place(id)).toMatchObject({ confirmationId: id });
  });

  it("accepts only whole travel minutes between 0 and one day", async () => {
    const id = await confirm();
    for (const travelMinutes of [-1, 1.5, NaN, Infinity, 1_441, 40_000, "15", null, undefined]) {
      await refused(id, "invalid_travel_minutes", { travelMinutes });
    }
    expect(await place(id, { travelMinutes: 0 })).toMatchObject({ travelMinutes: 0 });
    await newCart();
    expect(await place(await confirm(), { travelMinutes: 1_440 })).toMatchObject({ travelMinutes: 1_440 });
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
  // The database refuses most of these itself, so its rule is removed here to prove that placeOrder also checks.
  describe("without the database's snapshot rule", () => {
    let rule: string;
    beforeAll(async () => {
      const [found] = await db.select({ rule: sql<string>`pg_get_constraintdef(oid)` }).from(sql`pg_constraint`).where(sql`conname = 'confirmation_items_priced'`);
      rule = found!.rule;
      await db.execute(sql`alter table confirmation drop constraint confirmation_items_priced`);
    });
    afterAll(async () => {
      await db.delete(schema.confirmation).where(sql`${schema.confirmation.consumedAt} is null`);
      await db.execute(sql.raw(`alter table confirmation add constraint confirmation_items_priced ${rule}`));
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
  });

  it("holds evaluator accounts to their own budget", async () => {
    await db.update(schema.profile).set({ accountKind: "evaluator", pricingMode: "evaluator", defaultBudgetPaise: 40_000 }).where(eq(schema.profile.userId, userId));
    const plain = { pricingMode: "evaluator" as const, feesPaise: 0, discountPaise: 0, payablePaise: 25_000, breakdown: breakdown([], []) };
    await refused(await confirm(plain), "account_changed");
    await refused(await confirm({ ...plain, hardBudgetPaise: 90_000 }), "account_changed");
    expect(await place(await confirm({ ...plain, hardBudgetPaise: 40_000 }))).toMatchObject({ payablePaise: 25_000, feesPaise: 0 });
  });
});

describe("direct SQL that bypasses placeOrder", () => {
  const [two, one] = items as [typeof items[0], typeof items[0]];
  let orderId: string;
  let confirmationId: string;
  const state = async () => ({
    order: await db.select().from(schema.order).where(eq(schema.order.id, orderId)),
    items: await db.select().from(schema.orderItem).where(eq(schema.orderItem.orderId, orderId)).orderBy(schema.orderItem.dishId),
    confirmation: await db.select().from(schema.confirmation).where(eq(schema.confirmation.id, confirmationId)),
  });
  /** Drizzle wraps database errors, except those raised at commit. */
  async function rejectedBy(query: Promise<unknown>, rule: string) {
    const error = await query.then(() => undefined, (e: Error) => e);
    expect(error, "expected the database to reject this").toBeDefined();
    expect(`${error!.message} ${(error!.cause as Error | undefined)?.message}`).toContain(rule);
  }
  const placed = async () => {
    confirmationId = await confirm();
    orderId = (await place(confirmationId)).id;
  };
  const item = (dishId = "D4", restaurantId = "R1") =>
    sql`insert into order_item values (${orderId}, ${dishId}, ${restaurantId}, 'Four', 100, 1)`;
  const update = (set: string) => sql`update order_item set ${sql.raw(set)} where order_id = ${orderId} and dish_id = 'D1'`;

  it.each<[string, () => ReturnType<typeof sql>, string]>([
    ["adding an unapproved item", () => item(), "order_matches_snapshot"],
    ["adding an item from another restaurant", () => item("D3", "R2"), "order_item_order_restaurant"],
    ["adding an approved item twice", () => item("D1"), "order_item_order_id_dish_id_pk"],
    ["deleting an item", () => sql`delete from order_item where order_id = ${orderId} and dish_id = 'D1'`, "order_matches_snapshot"],
    ["deleting every item", () => sql`delete from order_item where order_id = ${orderId}`, "order_matches_snapshot"],
    ["changing a quantity", () => update("quantity = 9"), "order_matches_snapshot"],
    ["changing a dish", () => update("dish_id = 'D4'"), "order_matches_snapshot"],
    ["changing a unit price", () => update("unit_price_paise = 1"), "order_matches_snapshot"],
    ["changing a restaurant", () => update("restaurant_id = 'R2'"), "order_item_order_restaurant"],
    ["changing a name", () => update("name = 'Other'"), "order_matches_snapshot"],
    ["changing the order's address", () => sql`update "order" set delivery_address = '221B' where id = ${orderId}`, "order_matches_snapshot"],
    ["removing the order's address", () => sql`update "order" set delivery_address = null where id = ${orderId}`, "order_matches_snapshot"],
    ["changing the order's breakdown", () => sql`update "order" set breakdown = '{}' where id = ${orderId}`, "order_matches_snapshot"],
    ["making the travel time negative", () => sql`update "order" set travel_minutes = -1 where id = ${orderId}`, "order_travel_minutes"],
    ["changing the approved items", () => sql`update confirmation set items = '[]' where id = ${confirmationId}`, "confirmation_frozen_after_use"],
    ["changing the approved address", () => sql`update confirmation set delivery_address = '221B' where id = ${confirmationId}`, "confirmation_frozen_after_use"],
    ["deleting the confirmation", () => sql`delete from confirmation where id = ${confirmationId}`, "order_matches_confirmation"],
    ["truncating the items", () => sql`truncate order_item`, "order_item_no_truncate"],
    ...["order", "confirmation", "cart", "user", "dish", "restaurant"].map((table) =>
      [`truncating ${table} with cascade`, () => sql.raw(`truncate "${table}" cascade`), "order_item_no_truncate"] as [string, () => ReturnType<typeof sql>, string]),
  ])("cannot damage a placed order by %s", async (_name, query, rule) => {
    await placed();
    const before = await state();
    expect(before.items).toHaveLength(2);
    await rejectedBy(db.execute(query()), rule);
    expect(await state()).toEqual(before);
  });

  it("cannot change the snapshot and the order together", async () => {
    await placed();
    const before = await state();
    await rejectedBy(db.transaction(async (tx) => {
      await tx.execute(update("quantity = 9"));
      await tx.execute(sql`update confirmation set items = jsonb_set(items, '{1,quantity}', '9') where id = ${confirmationId}`);
    }), "confirmation_frozen_after_use");
    expect(await state()).toEqual(before);
  });

  it("cannot move an item to another order", async () => {
    await placed();
    const target = orderId;
    await newCart();
    await placed();
    const before = await state();
    await rejectedBy(db.execute(update(`order_id = '${target}', dish_id = 'D4'`)), "order_matches_snapshot");
    expect(await state()).toEqual(before);
  });

  /** Uses the confirmation and creates the order in one transaction, without placeOrder. */
  const insertOrder = (id: string, lines: typeof items, deliveryAddress = "1 Test Road", takeItemsFrom?: string) => db.transaction(async (tx) => {
    const [used] = await tx.update(schema.confirmation).set({ consumedAt: sql`now()` }).where(eq(schema.confirmation.id, id)).returning();
    const { cartVersion, restaurantId, pricingMode, subtotalPaise, feesPaise, discountPaise, payablePaise, breakdown } = used!;
    const [order] = await tx.insert(schema.order).values({
      userId, confirmationId: id, cartId, cartVersion, restaurantId, pricingMode, subtotalPaise, feesPaise, discountPaise, payablePaise, breakdown,
      deliveryAddress, prepMinutes: 1, travelMinutes: 1, placedAt: sql`now()`,
    }).returning();
    if (lines.length) await tx.insert(schema.orderItem).values(lines.map((l) => ({ ...l, orderId: order!.id, restaurantId: "R1" })));
    if (takeItemsFrom) await tx.update(schema.orderItem).set({ orderId: order!.id }).where(eq(schema.orderItem.orderId, takeItemsFrom));
    await tx.update(schema.cart).set({ status: "ordered" }).where(eq(schema.cart.id, cartId));
    return order!.id;
  });

  it("cannot build a new order out of another order's items", async () => {
    await placed();
    const before = await state();
    await newCart();
    const id = await confirm();
    // The new order would match its own snapshot, so only the emptied order is wrong.
    await rejectedBy(insertOrder(id, [], undefined, orderId), "order_matches_snapshot");
    await nothingPlaced(id);
    expect(await state()).toEqual(before);
  });

  it("cannot create an order that differs from the snapshot, and leaves nothing behind", async () => {
    const id = await confirm();
    for (const lines of [[], [one], [two], [two, one, { ...one, dishId: "D4" }], [two, { ...one, quantity: 1 }], [two, { ...one, unitPricePaise: 1 }]]) {
      await rejectedBy(insertOrder(id, lines), "order_matches_snapshot");
      await nothingPlaced(id);
    }
    await rejectedBy(insertOrder(id, items, "221B Baker Street"), "order_matches_snapshot");
    await nothingPlaced(id);
    expect(await place(id)).toMatchObject({ confirmationId: id });
  });

  it.each<[string, unknown]>([
    ["no items", []],
    ["a missing item", [one]],
    ["an extra item", [...items, { ...one, dishId: "D4" }]],
    ["a repeated item", [{ ...two, quantity: 1 }, { ...one, quantity: 1 }, { ...one, quantity: 1 }]],
    ["another quantity", [two, { ...one, quantity: 1 }]],
    ["another price", [two, { ...one, unitPricePaise: 1 }]],
    ["a price of 0", [{ ...two, unitPricePaise: 0 }, { ...one, unitPricePaise: 12_500 }]],
    ["a negative price", [{ ...two, unitPricePaise: -5_000 }, { ...one, unitPricePaise: 15_000 }]],
    ["a quantity of 0", [{ ...two, quantity: 0 }, { ...one, unitPricePaise: 12_500 }]],
    ["a quantity of 51", [{ ...two, unitPricePaise: 500, quantity: 51 }]],
    ["no price", [...items, { dishId: "D4", name: "Four", quantity: 1 }]],
    ["no quantity", [...items, { dishId: "D4", name: "Four", unitPricePaise: 100 }]],
    ["no dish", [two, { ...one, dishId: undefined }]],
    ["no name", [two, { ...one, name: undefined }]],
    ["an item that is null", [...items, null]],
  ])("cannot approve a snapshot with %s", async (_name, snapshot) => {
    const bad = snapshot as typeof items;
    await rejectedBy(confirm({ items: bad }), "confirmation_items_priced");
    const id = await confirm();
    await rejectedBy(db.update(schema.confirmation).set({ items: bad }).where(eq(schema.confirmation.id, id)).execute(), "confirmation_items_priced");
    expect(await place(id)).toMatchObject({ confirmationId: id });
  });

  it("cannot approve a subtotal that differs from the items, or a snapshot that is not a list", async () => {
    await rejectedBy(confirm({ subtotalPaise: 100, payablePaise: 2_100 }), "confirmation_items_priced");
    await rejectedBy(confirm({ subtotalPaise: 25_001, payablePaise: 27_001 }), "confirmation_items_priced");
    for (const items of [{}, "x", 1, null]) await expect(confirm({ items: items as never })).rejects.toThrow();
  });

  it("still allows a matching order, edits before use and cancelling, but not deleting the user", async () => {
    confirmationId = await confirm({ items: [{ ...two, quantity: 5 }] });
    await db.update(schema.confirmation).set({ items }).where(eq(schema.confirmation.id, confirmationId));
    orderId = await insertOrder(confirmationId, items);
    expect((await state()).items).toHaveLength(2);
    await db.update(schema.order).set({ cancelledAt: sql`now()` }).where(eq(schema.order.id, orderId));
    expect((await state()).order[0]!.cancelledAt).not.toBeNull();
    const before = await state();
    await rejectedBy(db.delete(schema.user).where(eq(schema.user.id, userId)), "order_user_id_user_id_fk");
    expect(await state()).toEqual(before);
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
      await newCart();
      const id = await confirm();
      const { done, codes } = await settle(orderFirst ? [place(id), add("D1", 9)] : [add("D1", 9), place(id)]);
      expect(done).toHaveLength(1);
      expect([["cart_not_found"], ["cart_changed"]]).toContainEqual(codes);
      expect(await orders()).toHaveLength(codes[0] === "cart_not_found" ? 1 : 0);
    }
  });

  it("an edited snapshot and an order never both succeed", async () => {
    for (const orderFirst of [true, false]) {
      await newCart();
      const id = await confirm();
      const edit = () => db.update(schema.confirmation).set({ items: [items[0]!, { ...items[1]!, name: "Edited" }] }).where(eq(schema.confirmation.id, id)).execute();
      const { done } = await settle(orderFirst ? [place(id), edit()] : [edit(), place(id)]);
      expect(done).toHaveLength(1);
      const [order] = await orders();
      const lines = order ? await db.select().from(schema.orderItem).where(eq(schema.orderItem.orderId, order.id)) : [];
      expect(lines).toHaveLength(order ? 2 : 0);
    }
  });

  it.runIf(serverUrl)("an order waits for a price change in progress, then refuses", async () => {
    const id = await confirm();
    let placing: Promise<unknown>;
    await db.transaction(async (tx) => {
      await tx.update(schema.dish).set({ pricePaise: sql`${schema.dish.pricePaise} + 1` }).where(eq(schema.dish.id, "D1"));
      placing = place(id).then(() => "placed", (e: Error & { code?: string }) => e.code);
      expect(await Promise.race([placing, new Promise((resolve) => setTimeout(resolve, 500, "waiting"))])).toBe("waiting");
    });
    expect(await placing!).toBe("price_changed");
    expect(await orders()).toEqual([]);
    await db.update(schema.dish).set({ pricePaise: sql`${schema.dish.pricePaise} - 1` }).where(eq(schema.dish.id, "D1"));
  });

  it.runIf(serverUrl).each([
    ["a price", () => sql`update dish set price_paise = price_paise + 1 where id = 'D1'`, "55P03"],
    ["the opening status", () => sql`update restaurant set is_open = false where id = 'R1'`, "55P03"],
    ["a dish of another cart", () => sql`update dish set price_paise = price_paise where id = 'D4'`, undefined],
  ] as const)("while an order is being placed, changing %s has to wait only if the order uses it", async (_name, change, code) => {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select lock_catalogue_for_cart(${cartId}::uuid)`);
      const result = await db.transaction(async (other) => {
        await other.execute(sql`set local lock_timeout = '300ms'`);
        await other.execute(change());
      }).then(() => undefined, (e: Error) => (e.cause as { code?: string }).code);
      expect(result).toBe(code);
    });
  });

  it("simultaneous cart changes each count", async () => {
    const { codes } = await settle([1, 2, 3, 4].map((n) => add("D1", n)));
    expect(codes).toEqual([]);
    expect((await cart()).version).toBe(7);
  });
});
