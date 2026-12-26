import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { authenticate, deactivateAccount, schema, type Db } from "@twiggy/db";
import { createTestDb } from "@twiggy/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildApp } from "./app.ts";

type Json = Record<string, any>;
let test: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let app: ReturnType<typeof buildApp>;
beforeAll(async () => { test = await createTestDb(); db = test.db; app = buildApp({ db, tokensPerMinute: 1_000 }); await app.listen({ port: 0, host: "127.0.0.1" }); });
afterAll(async () => { await app.close(); await test.close(); });

async function call(method: "GET" | "POST" | "PUT", url: string, token?: string, payload?: Json) {
  const res = await app.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.json() as Json, code: res.json().error?.code as string | undefined };
}
const PASSWORD = "correct horse battery";
let count = 0;
const person = (over: Json = {}) => ({ name: "Asha", email: `asha${++count}@example.com`, password: PASSWORD, diet: "veg", allergens: ["Peanuts"], city: "pune", address: "12 Lake Road", default_budget: 500, ...over });
async function signUp(over: Json = {}) {
  const input = person(over);
  const { status, body } = await call("POST", "/api/auth/signup", undefined, input);
  expect([status, Object.keys(body)]).toEqual([201, ["token"]]);
  return { ...input, token: body.token as string };
}
const logIn = (email: string, password = PASSWORD) => call("POST", "/api/auth/login", undefined, { email, password });

it("signs up a normal account with its profile, and stores neither the password nor the token", async () => {
  const { token, email } = await signUp({ account_kind: "evaluator", accountKind: "evaluator" });
  expect((await call("GET", "/api/profile", token)).body).toEqual({
    name: "Asha", email, account_kind: "standard", diet: "veg", allergens: ["peanut"], city: "Pune", address: "12 Lake Road", default_budget: 500, default_budget_paise: 50_000,
  });
  const rows = await test.owner.select().from(schema.account);
  const stored = JSON.stringify([rows, await test.owner.select().from(schema.accessToken)]);
  for (const secret of [PASSWORD, token]) expect(stored).not.toContain(secret);
  for (const { password } of rows) expect(password).toMatch(/^scrypt\$32768\$8\$3\$/);
  // The same password never gives the same hash.
  await signUp();
  expect(new Set((await test.owner.select().from(schema.account)).map((r) => r.password)).size).toBe(rows.length + 1);
});

it("logs in with the right password only, and does not say what was wrong", async () => {
  const { email, token } = await signUp();
  const { status, body } = await logIn(` ${email.toUpperCase()} `);
  expect(status).toBe(200);
  expect(body.token).not.toBe(token);
  expect((await call("GET", "/api/profile", body.token)).body.email).toBe(email);
  const [wrong, unknown] = [await logIn(email, "not the password"), await logIn("nobody@example.com")];
  expect([wrong.status, wrong.code]).toEqual([401, "wrong_login"]);
  expect(unknown).toEqual(wrong);
  // Test accounts have an email-like name, but no login.
  await call("POST", "/api/eval/token", undefined, { diet: "veg", allergens: [], city: "Pune" });
  const evaluator = (await test.owner.select().from(schema.user)).find((u) => u.email.endsWith("@evaluator.invalid"))!;
  expect((await logIn(evaluator.email)).status).toBe(401);
});

it("refuses a taken email, also twice at once, and invalid input", async () => {
  const { email } = await signUp();
  expect((await call("POST", "/api/auth/signup", undefined, person({ email: email.toUpperCase() }))).code).toBe("email_taken");
  const same = person();
  const both = await Promise.all([1, 2].map(() => call("POST", "/api/auth/signup", undefined, same)));
  expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  for (const over of [{ email: "no" }, { password: "short" }, { password: "x".repeat(129) }, { name: " " }, { diet: "vegan" }, { default_budget: -1 }, { address: "x" }]) {
    expect([over, (await call("POST", "/api/auth/signup", undefined, person(over))).code]).toEqual([over, "invalid_request"]);
  }
  expect((await call("POST", "/api/auth/signup", undefined, person({ allergens: ["sesame"] }))).code).toBe("unknown_allergen");
  expect((await call("POST", "/api/auth/signup", undefined, person({ city: "Paris" }))).code).toBe("unknown_city");
});

it("stops guessing one person's password, without locking out others", async () => {
  const [a, b] = [await signUp(), await signUp()];
  for (let i = 0; i < 10; i++) expect((await logIn(a.email, "guess")).status).toBe(401);
  expect((await logIn(a.email)).status).toBe(429);
  expect((await logIn(b.email)).status).toBe(200);
});

it("does not count right passwords as guesses, so a demo account can be shared", async () => {
  const { email } = await signUp();
  for (let i = 0; i < 12; i++) expect((await logIn(email)).status).toBe(200);
  for (let i = 0; i < 9; i++) expect((await logIn(email, "guess")).status).toBe(401);
  expect((await logIn(email)).status).toBe(200);
  const together = await Promise.all(Array.from({ length: 5 }, () => logIn(email, "guess")));
  expect(together.map((r) => r.status).sort()).toEqual([401, 429, 429, 429, 429]);
});

it("ends only the session that logs out, and every session of a closed account", async () => {
  const { email, token } = await signUp();
  const second = (await logIn(email)).body.token;
  const forApp = (await call("POST", "/api/auth/token", token, {})).body.token;
  expect((await call("POST", "/api/auth/logout", token, {})).status).toBe(200);
  expect(await Promise.all([token, second, forApp].map(async (t) => (await call("GET", "/api/profile", t)).status))).toEqual([401, 200, 200]);
  const { userId } = (await authenticate(db, second))!;
  await deactivateAccount(db, userId);
  expect((await call("GET", "/api/profile", second)).status).toBe(401);
  expect((await logIn(email)).status).toBe(401);
  for (const [method, url] of [["GET", "/api/profile"], ["PUT", "/api/profile"], ["POST", "/api/auth/logout"], ["POST", "/api/auth/token"]] as const) expect((await call(method, url, undefined, method === "GET" ? undefined : {})).status).toBe(401);
});

it("updates the profile, and the new rules apply to the next search, cart and order", async () => {
  const { token } = await signUp({ diet: "nonveg", allergens: [] });
  const put = (body: Json) => call("PUT", "/api/profile", token, body);
  expect((await call("POST", "/api/cart/items", token, { dish_id: "D0002" })).status).toBe(200);
  const before = (await call("POST", "/api/orders/preview", token, {})).body;
  expect(before.delivery_address).toBe("12 Lake Road, Pune");
  expect((await put({ diet: "veg", address: "7 Hill Street", default_budget: null })).body).toMatchObject({ diet: "veg", address: "7 Hill Street", default_budget_paise: null, allergens: [], city: "Pune" });
  // A preview from before the change cannot slip a dish past the new diet.
  await call("POST", `/api/confirmations/${before.confirmation_id}/approve`, token, {});
  expect((await call("POST", "/api/orders", token, { confirmation_id: before.confirmation_id })).code).toBe("unsafe_dish");
  expect((await call("POST", "/api/cart/items", token, { dish_id: "D0002" })).code).toBe("unsafe_dish");
  await call("POST", "/api/cart/items", token, { dish_id: "D0004", replace_cart: true });
  expect((await call("POST", "/api/orders/preview", token, {})).body.delivery_address).toBe("7 Hill Street, Pune");
  // The old address is not in the new city.
  expect((await put({ city: "Mumbai" })).body).toMatchObject({ city: "Mumbai", address: null });
  for (const body of [{ diet: "vegan" }, { default_budget: 0 }, { allergens: "peanut" }]) expect((await put(body)).code).toBe("invalid_request");
  expect((await put({ account_kind: "evaluator", email: "x@example.com" })).body.account_kind).toBe("standard");
});

it("keeps the carts, previews, orders and profiles of two people apart, on REST and MCP", async () => {
  const [a, b] = [await signUp(), await signUp({ name: "Ben" })];
  const connect = async (token: string) => {
    const client = new Client({ name: "test", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    return { client, use: async (name: string, args: Json = {}) => JSON.parse((await client.callTool({ name, arguments: args }) as Json).content[0].text) as Json };
  };
  const [mine, theirs] = [await connect((await call("POST", "/api/auth/token", a.token, {})).body.token), await connect(b.token)];
  await mine.use("add_to_cart", { dish_id: "D0004" });
  expect((await call("GET", "/api/cart", a.token)).body.items).toHaveLength(1);
  expect((await theirs.use("view_cart")).items).toEqual([]);
  const { confirmation_id } = await mine.use("preview_order");
  expect((await theirs.use("place_order", { confirmation_id })).error.code).toBe("confirmation_not_found");
  expect((await call("POST", `/api/confirmations/${confirmation_id}/approve`, b.token, {})).status).toBe(409);
  const { order_id } = await mine.use("place_order", { confirmation_id });
  for (const [tool, args] of [["track_order", { order_id }], ["cancel_order", { order_id }], ["track_order", {}]] as const) expect((await theirs.use(tool, args)).error.code).toBe("order_not_found");
  await call("PUT", "/api/profile", b.token, { diet: "jain" });
  expect((await call("GET", "/api/profile", a.token)).body).toMatchObject({ name: "Asha", diet: "veg" });
  expect((await mine.use("track_order")).status).toBe("PLACED");
  await Promise.all([mine.client.close(), theirs.client.close()]);
});

it("keeps test accounts a separate mechanism: no profile changes and no extra tokens", async () => {
  const { token } = (await call("POST", "/api/eval/token", undefined, { diet: "jain", allergens: [], city: "Pune", budget: 500 })).body;
  expect((await call("GET", "/api/profile", token)).body).toMatchObject({ account_kind: "evaluator", diet: "jain" });
  expect((await call("PUT", "/api/profile", token, { default_budget: 9_999 })).code).toBe("test_account");
  expect((await call("POST", "/api/auth/token", token, {})).code).toBe("test_account");
});
