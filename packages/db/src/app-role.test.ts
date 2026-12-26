import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, expect, it } from "vitest";
import { deactivateAccount } from "./accounts.ts";
import { changeCart, placeOrder } from "./orders.ts";
import * as schema from "./schema.ts";
import { newDatabase } from "./testing.ts";

const client = newDatabase();
const db = drizzle(client, { schema });

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  await db.insert(schema.restaurant).values({ id: "R1", name: "R1", city: "Pune", cuisine: "x", description: "x", lat: 1, lng: 1, rating: 4, openHours: "10:00-23:00", isOpen: true, priceBand: 1 });
  await db.insert(schema.dish).values({ id: "D1", restaurantId: "R1", name: "One", vegType: "veg", jainFriendly: false, spiceLevel: 0, allergens: [], pricePaise: 10_000, prepMinutes: 10, rating: 4 });
  await client.exec("create role twiggy_app login");
  // Twice, as after a later migration (scripts/grant-app-role.ts).
  for (let i = 0; i < 2; i++) await client.exec(await readFile(new URL("../sql/app-role.sql", import.meta.url), "utf8"));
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
  "update dish set id = 'D9'",
  "update restaurant set id = 'R9'",
  "select from dish for share",
  "delete from \"user\"",
  "delete from profile",
  "delete from cart",
  "delete from access_token",
  "update profile set account_kind = 'standard'",
  "update access_token set expires_at = now()",
  "insert into dish select * from dish",
  "update confirmation set payable_paise = 1",
  'update "order" set payable_paise = 1',
  'delete from "order"',
  "update order_item set quantity = 2",
  "truncate order_item",
  "update provider_usage set cost_micro_usd = 0",
  "delete from provider_usage",
  "update tool_execution set args = '{}'",
  "update chat_message set message = '{}'",
  'alter table "order" disable trigger all',
  "delete from group_order",
  "update group_order set host_id = 'x'",
  "update group_order set code = 'x'",
  "delete from group_member",
  "drop table dish",
  "create table extra (id int)",
])("refuses the app login: %s", async (statement) => {
  // 42501: insufficient privilege.
  await expect(client.query(statement)).rejects.toMatchObject({ code: "42501" });
});

it("lets the app login save chat, tool calls and spending", async () => {
  await client.exec(`
    insert into conversation (id, user_id) values ('00000000-0000-4000-8000-000000000001', 'u');
    insert into chat_message (conversation_id, position, turn_id, message) values ('00000000-0000-4000-8000-000000000001', 0, gen_random_uuid(), '{}');
    insert into tool_execution (conversation_id, turn_id, tool_call_id, tool_name, args) values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'c1', 'add_to_cart', '{}');
    update tool_execution set status = 'succeeded', result = '{}', finished_at = now();
    insert into provider_usage (user_id, provider, model, cost_micro_usd, latency_ms) values ('u', 'p', 'm', 1, 1);
  `);
  // The same tool call cannot be recorded, and so cannot run, twice.
  await expect(client.query("insert into tool_execution (conversation_id, turn_id, tool_call_id, tool_name, args) select conversation_id, turn_id, tool_call_id, tool_name, args from tool_execution"))
    .rejects.toMatchObject({ code: "23505" });
});

it("lets the app login close an account and keep its orders", async () => {
  await db.insert(schema.session).values({ id: "s", userId: "u", token: "t", expiresAt: new Date() });
  await db.update(schema.profile).set({ address: "1 Home Road" });
  const orders = await db.select().from(schema.order);
  expect(orders).toHaveLength(1);
  await deactivateAccount(db, "u");
  expect(await db.select().from(schema.order)).toEqual(orders);
  expect((await db.select().from(schema.user))[0]).toMatchObject({ id: "u", name: "Closed account", email: "u@closed.invalid" });
  expect((await db.select().from(schema.profile))[0]!.address).toBeNull();
  expect(await db.select().from(schema.session)).toEqual([]);
});

it("gives the app login server-side time limits", async () => {
  const { rows } = await client.query<{ rolconfig: string[] }>("select rolconfig from pg_roles where rolname = 'twiggy_app'");
  expect(rows[0]!.rolconfig.sort()).toEqual(["idle_in_transaction_session_timeout=10s", "lock_timeout=3s", "statement_timeout=5s"]);
});
