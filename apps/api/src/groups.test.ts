// Friends choose dishes through a shared link. The host then orders for everybody.
import { createEvaluator, deactivateAccount, authenticate, type Db } from "@twiggy/db";
import { createTestDb } from "@twiggy/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildApp } from "./app.ts";

type Json = Record<string, any>;
let test: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let app: ReturnType<typeof buildApp>;
const answers: string[] = [];
beforeAll(async () => { test = await createTestDb(); db = test.db; app = buildApp({ db, tokensPerMinute: 1_000 }); });
afterAll(async () => { await app.close(); await test.close(); });

const newUser = (over = {}) => createEvaluator(db, { diet: "nonveg", allergens: [], city: "Pune", budgetPaise: null, ...over });
async function call(method: "GET" | "POST", url: string, token?: string, payload?: Json) {
  const res = await app.inject({ method, url: `/api${url}`, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  answers.push(res.body);
  return { status: res.statusCode, body: res.json() as Json };
}
const refusal = ({ status, body }: { status: number; body: Json }) => [status, body.error?.code];
const start = async (host: string, restaurant_id = "R001") => (await call("POST", "/groups", host, { restaurant_id, name: "Asha" })).body.code as string;
const join = (token: string, code: string, name = "Ravi") => call("POST", `/groups/${code}/join`, token, { name });
const pick = (token: string, code: string, dish_id: string, quantity = 1) => call("POST", `/groups/${code}/picks`, token, { dish_id, quantity });
const checkout = (token: string, code: string) => call("POST", `/groups/${code}/checkout`, token, {});

it("goes from a shared link to one normal order", async () => {
  const [host, friend] = [await newUser(), await newUser()];
  const code = await start(host);
  expect((await call("GET", `/groups/${code}/invite`)).body).toEqual({ restaurant: "Spice Garden", city: "Pune", host: "Asha", open: true });
  expect(refusal(await call("GET", `/groups/${code}`, friend))).toEqual([403, "group_not_joined"]);
  expect((await join(friend, code)).status).toBe(200);
  await pick(host, code, "D0001", 2);
  await pick(friend, code, "D0001");
  await pick(friend, code, "D0002", 3);
  const { body } = await pick(friend, code, "D0002");
  expect(body).toMatchObject({ open: true, you_are_host: false, subtotal: 850, people: [
    { name: "Asha", is_you: false, is_host: true, subtotal: 400, items: [{ name: "Paneer Biryani", quantity: 2 }] },
    { name: "Ravi", is_you: true, is_host: false, subtotal: 450, items: [{ quantity: 1 }, { name: "Chicken Biryani", quantity: 1 }] },
  ] });

  // Whatever was in the host's cart makes room, also from another restaurant.
  await call("POST", "/cart/items", host, { dish_id: "D0007" });
  const cart = await checkout(host, code);
  expect(cart.body.items.map((i: Json) => [i.dish_id, i.quantity])).toEqual([["D0001", 3], ["D0002", 1]]);
  expect((await call("GET", "/cart", friend)).body.items).toEqual([]);
  // Nothing is ordered yet. The order needs the host's preview and yes, as always.
  expect(refusal(await call("GET", "/orders/latest", host))).toEqual([404, "order_not_found"]);
  const { confirmation_id, total } = (await call("POST", "/orders/preview", host, {})).body;
  expect(total).toBe(850);
  expect(refusal(await call("POST", "/orders", host, { confirmation_id }))).toEqual([409, "not_approved"]);
  await call("POST", `/confirmations/${confirmation_id}/approve`, host, {});
  expect((await call("POST", "/orders", host, { confirmation_id })).body.status).toBe("PLACED");

  for (const late of [await pick(friend, code, "D0004"), await checkout(host, code), await join(await newUser(), code)]) expect(refusal(late)).toEqual([409, "group_closed"]);
  expect((await call("GET", `/groups/${code}`, friend)).body.open).toBe(false);
});

it("checks each dish against the friend's rules and the host's, and tells nobody the host's allergens", async () => {
  const [host, friend] = [await newUser({ allergens: ["peanut"] }), await newUser({ diet: "veg", allergens: ["dairy"] })];
  const code = await start(host);
  await join(friend, code);
  expect(refusal(await pick(friend, code, "D0001"))).toEqual([409, "unsafe_dish"]);
  expect(refusal(await pick(friend, code, "D0002"))).toEqual([409, "unsafe_dish"]);
  const peanut = await pick(friend, code, "D0005");
  expect(refusal(peanut)).toEqual([409, "not_for_group"]);
  expect(JSON.stringify(peanut.body)).not.toMatch(/peanut[^ ]|allerg/);
  const menu = (await call("GET", `/groups/${code}/menu`, friend)).body;
  expect([menu.dishes.map((d: Json) => d.dish_id), menu.hidden_for_diet_or_allergens]).toEqual([["D0004", "D0006"], 4]);
  expect((await call("GET", `/groups/${code}/menu`, host)).body.dishes).toHaveLength(5);

  // The host's rules change after a friend has chosen: nothing reaches the cart, and the group stays open.
  await pick(friend, code, "D0004");
  await test.sql("update dish set allergens = '{peanut}' where id = 'D0004'");
  expect(refusal(await checkout(host, code))).toEqual([409, "unsafe_dish"]);
  expect((await call("GET", "/cart", host)).body.items).toEqual([]);
  await test.sql("update dish set allergens = '{}' where id = 'D0004'");
  expect((await checkout(host, code)).status).toBe(200);
});

it("lets only the right people do things", async () => {
  const [host, friend, stranger] = [await newUser(), await newUser(), await newUser()];
  const code = await start(host);
  await join(friend, code);
  expect(refusal(await checkout(host, code))).toEqual([409, "group_empty"]);
  await pick(friend, code, "D0004");
  expect(refusal(await checkout(friend, code))).toEqual([403, "group_not_host"]);
  for (const url of [`/groups/${code}`, `/groups/${code}/menu`]) {
    expect(refusal(await call("GET", url, stranger))).toEqual([403, "group_not_joined"]);
    expect((await call("GET", url)).status).toBe(401);
  }
  expect(refusal(await pick(stranger, code, "D0004"))).toEqual([403, "group_not_joined"]);
  expect(refusal(await pick(friend, code, "D0007"))).toEqual([404, "dish_not_found"]);
  expect(refusal(await call("GET", "/groups/aaaaaaaaaaaaaaaa/invite"))).toEqual([404, "group_not_found"]);
  expect(refusal(await call("GET", "/groups/short/invite"))).toEqual([400, "invalid_request"]);
  for (const quantity of [-1, 1.5, 51]) expect(refusal(await pick(friend, code, "D0004", quantity))).toEqual([400, "invalid_request"]);
  for (const name of ["", "  ", "x".repeat(41)]) expect(refusal(await join(stranger, code, name))).toEqual([400, "invalid_request"]);
  // Together they may not choose more than a cart can hold.
  await pick(host, code, "D0004", 49);
  expect(refusal(await pick(friend, code, "D0004", 2))).toEqual([400, "invalid_quantity"]);
  expect((await pick(friend, code, "D0004", 0)).body.people[1].items).toEqual([]);

  expect(refusal(await call("POST", "/groups", host, { restaurant_id: "R003", name: "Asha" }))).toEqual([409, "restaurant_closed"]);
  expect(refusal(await call("POST", "/groups", host, { restaurant_id: "R004", name: "Asha" }))).toEqual([409, "wrong_city"]);
  // A refused start leaves the running group alone. A new one closes it.
  expect((await call("GET", `/groups/${code}`, host)).body.open).toBe(true);
  const next = await start(host);
  expect([(await call("GET", `/groups/${code}`, host)).body.open, (await call("GET", `/groups/${next}`, host)).body.open]).toEqual([false, true]);
});

it("ends after three hours, holds 20 people, and survives clicks at the same moment", async () => {
  const host = await newUser();
  const [a, b] = await Promise.all([start(host), start(host)]);
  const open = (await Promise.all([a, b].map((code) => call("GET", `/groups/${code}`, host)))).filter((r) => r.body.open);
  expect(new Set(open.map((r) => r.body.code)).size).toBe(1);
  const code = open[0]!.body.code as string;
  const friends = await Promise.all(Array.from({ length: 20 }, () => newUser()));
  const joined = await Promise.all(friends.map((f, i) => join(f, code, `Friend ${i}`)));
  expect([joined.filter((r) => r.status === 200).length, joined.filter((r) => r.body.error?.code === "group_full").length]).toEqual([19, 1]);
  const inside = friends.filter((_, i) => joined[i]!.status === 200);
  await Promise.all(inside.map((f) => pick(f, code, "D0004", 2)));
  const [one, two] = await Promise.all([checkout(host, code), checkout(host, code)]);
  expect([one.status, two.status].sort()).toEqual([200, 409]);
  expect((await call("GET", "/cart", host)).body.items).toMatchObject([{ dish_id: "D0004", quantity: 38 }]);

  const later = await start(host);
  await test.sql(`update group_order set expires_at = now() - interval '1 second' where code = '${later}'`);
  expect([(await call("GET", `/groups/${later}/invite`)).body.open, refusal(await pick(host, later, "D0004"))]).toEqual([false, [409, "group_closed"]]);
});

it("forgets the name of a closed account, and never shows an account ID", async () => {
  const [host, friend] = [await newUser(), await newUser()];
  const code = await start(host);
  await join(friend, code, "Meera Secret");
  const { userId } = (await authenticate(db, friend))!;
  await deactivateAccount(db, userId);
  expect((await call("GET", `/groups/${code}`, host)).body.people[1].name).toBe("Closed account");
  expect(answers.join("\n")).not.toContain(userId);
  await deactivateAccount(db, (await authenticate(db, host))!.userId);
  expect((await call("GET", `/groups/${code}/invite`)).body.open).toBe(false);
});
