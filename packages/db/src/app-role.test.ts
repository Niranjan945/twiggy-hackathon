import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, expect, it } from "vitest";
import { changeCart, placeOrder } from "./orders.ts";
import * as schema from "./schema.ts";

const client = new PGlite();
const db = drizzle(client, { schema });

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  await db.insert(schema.restaurant).values({ id: "R1", name: "R1", city: "Pune", cuisine: "x", description: "x", lat: 1, lng: 1, rating: 4, openHours: "10:00-23:00", isOpen: true, priceBand: 1 });
  await db.insert(schema.dish).values({ id: "D1", restaurantId: "R1", name: "One", vegType: "veg", jainFriendly: false, spiceLevel: 0, allergens: [], pricePaise: 10_000, prepMinutes: 10, rating: 4 });
  await client.exec("create role twiggy_app login");
  await client.exec(await readFile(new URL("../sql/app-role.sql", import.meta.url), "utf8"));
  await client.exec("set role twiggy_app");
});
afterAll(() => client.close());

it("lets the app login run the whole ordering path", async () => {
  await db.insert(schema.user).values({ id: "u", name: "u", email: "u@example.test" });
  await db.insert(schema.profile).values({ userId: "u", diet: "veg", city: "Pune" });
  const [cart] = await db.insert(schema.cart).values({ userId: "u" }).returning();
  const { version } = await changeCart(db, { userId: "u", cartId: cart!.id, change: { dishId: "D1", quantity: 1 } });
  const [preview] = await db.insert(schema.confirmation).values({
    userId: "u", cartId: cart!.id, cartVersion: version, restaurantId: "R1", pricingMode: "evaluator",
    items: [{ dishId: "D1", name: "One", unitPricePaise: 10_000, quantity: 1 }], subtotalPaise: 10_000, payablePaise: 10_000,
    breakdown: { fees: [], discounts: [], futureBenefits: [] }, expiresAt: new Date(Date.now() + 60_000),
  }).returning();
  await db.update(schema.confirmation).set({ approvedAt: new Date(Date.now() - 1_000), approvedVia: "web" });
  const order = await placeOrder(db, { userId: "u", confirmationId: preview!.id, travelMinutes: 10 });
  expect(order.payablePaise).toBe(10_000);
  await db.update(schema.order).set({ cancelledAt: new Date() });
});

it.each([
  "update dish set price_paise = 1",
  "update restaurant set is_open = true",
  "insert into dish select * from dish",
  "update confirmation set payable_paise = 1",
  'update "order" set payable_paise = 1',
  'delete from "order"',
  "update order_item set quantity = 2",
  "truncate order_item",
  'alter table "order" disable trigger all',
  "drop table dish",
  "create table extra (id int)",
])("refuses the app login: %s", async (statement) => {
  // 42501: insufficient privilege.
  await expect(client.query(statement)).rejects.toMatchObject({ code: "42501" });
});

it("gives the app login server-side time limits", async () => {
  const { rows } = await client.query<{ rolconfig: string[] }>("select rolconfig from pg_roles where rolname = 'twiggy_app'");
  expect(rows[0]!.rolconfig.sort()).toEqual(["idle_in_transaction_session_timeout=10s", "lock_timeout=3s", "statement_timeout=5s"]);
});
