import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport, type ClientOptions } from "@modelcontextprotocol/client";
import { authenticate, issueToken, schema, type Db } from "@twiggy/db";
import { createTestDb, INJECTION } from "@twiggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.ts";
import { operations } from "./operations.ts";

type Json = Record<string, any>;
let test: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let app: ReturnType<typeof buildApp>;
let origin: string;
const responses: string[] = [];

beforeAll(async () => {
  test = await createTestDb();
  db = test.db;
  app = buildApp({ db, tokensPerMinute: 1_000, allowedOrigins: ["https://genie.example"] });
  await app.listen({ port: 0, host: "127.0.0.1" });
  origin = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
afterAll(async () => { await app.close(); await test.close(); });

async function call(method: "GET" | "POST", url: string, token?: string, body?: unknown) {
  const res = await app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(body !== undefined && { payload: body as object }) });
  responses.push(res.body);
  return { status: res.statusCode, headers: res.headers, body: res.json() as Json };
}
const profile = (over = {}) => ({ diet: "veg", allergens: [], city: "Pune", budget: 5_000, ...over });
async function newUser(over = {}): Promise<string> {
  const { status, body } = await call("POST", "/api/eval/token", undefined, profile(over));
  expect([status, Object.keys(body)]).toEqual([200, ["token"]]);
  return body.token;
}
const add = (token: string, dish_id: string, over = {}) => call("POST", "/api/cart/items", token, { dish_id, ...over });
const preview = (token: string, over = {}) => call("POST", "/api/orders/preview", token, over);
const order = (token: string, confirmation_id: string, over = {}) => call("POST", "/api/orders", token, { confirmation_id, ...over });
/** The user's click on Approve, then the order. */
async function place(token: string, confirmation_id: string, over = {}) {
  await call("POST", `/api/confirmations/${confirmation_id}/approve`, token, over);
  return order(token, confirmation_id);
}
const refusal = ({ status, body }: { status: number; body: Json }) => [status, body.error?.code];
const orderCount = async () => (await db.select().from(schema.order)).length;

describe("POST /api/eval/token", () => {
  it("creates a separate evaluator with a hard budget, and stores only a hash of the token", async () => {
    const [a, b] = [await newUser({ allergens: ["Peanuts", "nuts"], city: "pune", budget: 250.5 }), await newUser()];
    expect(a).not.toBe(b);
    const rows = await db.select().from(schema.accessToken);
    expect(JSON.stringify(rows)).not.toContain(a);
    const [saved] = (await db.select().from(schema.profile)).filter((p) => p.defaultBudgetPaise === 25_050);
    expect(saved).toMatchObject({ accountKind: "evaluator", pricingMode: "evaluator", city: "Pune", allergens: ["peanut", "tree_nut"] });
  });

  it.each([
    [{ diet: "vegan" }, "invalid_request"], [{ budget: -1 }, "invalid_request"], [{ budget: "500" }, "invalid_request"], [{ budget: 0 }, "invalid_request"],
    [{ allergens: "peanut" }, "invalid_request"], [{ allergens: ["sesame"] }, "unknown_allergen"], [{ city: "Paris" }, "unknown_city"],
  ])("refuses %j", async (over, code) => {
    expect(refusal(await call("POST", "/api/eval/token", undefined, profile(over)))).toEqual([400, code]);
  });

  it("accepts a profile without a budget, which can order but still needs every approval", async () => {
    for (const budget of [undefined, null]) {
      const token = await newUser({ budget });
      await add(token, "D0004");
      expect((await call("GET", "/api/cart", token)).body.budget).toBeNull();
      expect(refusal(await preview(token, { max_total: 99 }))).toEqual([409, "over_budget"]);
      const { confirmation_id } = (await preview(token, budget === null ? { max_total: 100 } : {})).body;
      expect(refusal(await order(token, confirmation_id))[1]).toBe("not_approved");
      expect((await place(token, confirmation_id)).body).toMatchObject({ status: "PLACED", total: 100 });
    }
  });

  it("ignores attempts to choose the account type or pricing", async () => {
    const token = await newUser({ pricing_mode: "demo", pricingMode: "demo", account_kind: "standard" });
    await add(token, "D0004");
    expect((await call("GET", "/api/cart", token)).body).toMatchObject({ fees: 0, total: 100, budget: { is_hard_limit: true } });
  });

  it("limits how many tokens one address can create", async () => {
    const limited = buildApp({ db, tokensPerMinute: 2 });
    const send = () => limited.inject({ method: "POST", url: "/api/eval/token", payload: profile() });
    expect([(await send()).statusCode, (await send()).statusCode]).toEqual([200, 200]);
    const third = await send();
    expect([third.statusCode, third.json().error.code]).toEqual([429, "too_many_requests"]);
    await limited.close();
  });
});

it("rejects missing, invented, expired and revoked tokens on every protected route", async () => {
  const [expired, revoked] = [await newUser(), await newUser()];
  for (const [column, token] of [["expires_at", expired], ["revoked_at", revoked]] as const) {
    await test.sql(`update access_token set ${column} = now() where user_id = $1`, [(await authenticate(db, token))!.userId]);
  }
  const id = randomUUID();
  for (const token of [undefined, "twg_invented", expired, revoked]) {
    for (const [method, url] of [["GET", "/api/restaurants"], ["GET", "/api/restaurants/R001/menu"], ["GET", "/api/cart"], ["POST", "/api/cart/items"], ["POST", "/api/orders/preview"],
      ["POST", "/api/orders"], ["GET", "/api/orders/latest"], ["GET", `/api/orders/${id}`], ["POST", `/api/orders/${id}/cancel`], ["POST", `/api/confirmations/${id}/approve`], ["POST", "/mcp"]] as const) {
      const result = await call(method, url, token, method === "POST" ? {} : undefined);
      expect([url, ...refusal(result), result.headers["www-authenticate"]]).toEqual([url, 401, "unauthorized", "Bearer"]);
    }
  }
});

describe("search and menu", () => {
  const names = (body: Json) => body.restaurants.flatMap((r: Json) => r.dishes.map((d: Json) => d.name));

  it("shows only open restaurants in the user's city and dishes they can have", async () => {
    const { body } = await call("GET", "/api/restaurants", await newUser({ allergens: ["peanut"] }));
    expect(names(body).sort()).toEqual(["Jain Dal", "Paneer Biryani", "Paneer Biryani", "Party Platter"]);
    expect(names((await call("GET", "/api/restaurants", await newUser({ diet: "jain" }))).body)).toEqual(["Jain Dal"]);
  });

  it("ranks by quality unless the cheapest is asked for, and handles plurals", async () => {
    const token = await newUser();
    const ids = async (query: string) => (await call("GET", `/api/restaurants?${query}`, token)).body.restaurants.map((r: Json) => r.dishes[0].dish_id);
    expect(await ids("query=paneer%20biryanis")).toEqual(["D0001", "D0007"]);
    expect(await ids("query=paneer%20biryani&sort=price")).toEqual(["D0007", "D0001"]);
    expect(await ids("max_price=150&query=paneer")).toEqual(["D0007"]);
    expect(await ids("min_spice=4")).toEqual(["D0005"]);
    // A real model searched for "spicy", which no dish is called.
    expect(await ids("min_spice=4&query=something%20spicy")).toEqual(["D0005"]);
    expect(await ids("max_delivery_minutes=16")).toEqual(["D0004"]);
  });

  it("never shows a dish above an evaluator's budget, and says when a match is not exact", async () => {
    const token = await newUser({ budget: 150 });
    const { body } = await call("GET", "/api/restaurants?query=paneer%20biryani", token);
    expect(names(body)).toEqual(["Paneer Biryani"]);
    expect((await call("GET", "/api/restaurants?query=paneer%20pizza", token)).body).toMatchObject({ exact_match: false });
    expect((await call("GET", "/api/restaurants?query=midnight%20rolls", token)).body).toMatchObject({ exact_match: false, closed_matches: ["Night Kitchen"], restaurants: [] });
  });

  it("hides unsafe dishes from a menu but says how many", async () => {
    const { body } = await call("GET", "/api/restaurants/R001/menu", await newUser({ allergens: ["dairy"] }));
    expect(body.dishes.map((d: Json) => d.dish_id)).toEqual(["D0004", "D0005", "D0006"]);
    expect(body).toMatchObject({ hidden_for_diet_or_allergens: 3, is_open: true, delivers_to_you: true });
    expect(body.dishes[0]).toMatchObject({ price: 100, price_paise: 10_000 });
    expect(refusal(await call("GET", "/api/restaurants/R999/menu", await newUser()))).toEqual([404, "restaurant_not_found"]);
  });
});

describe("cart", () => {
  it("adds, sets and removes with exact totals", async () => {
    const token = await newUser();
    expect((await add(token, "D0001")).body).toMatchObject({ total_paise: 20_000 });
    expect((await add(token, "D0001", { quantity: 2 })).body.items[0].quantity).toBe(3);
    expect((await add(token, "D0001", { quantity: 2, mode: "set" })).body).toMatchObject({ total_paise: 40_000, total: 400 });
    expect((await add(token, "D0004")).body.total_paise).toBe(50_000);
    expect((await add(token, "D0001", { quantity: 0 })).body.items.map((i: Json) => i.dish_id)).toEqual(["D0004"]);
  });

  it.each([
    [{ diet: "veg" }, "D0002", 409, "unsafe_dish"], [{ diet: "veg" }, "D0003", 409, "unsafe_dish"], [{ diet: "eggetarian" }, "D0002", 409, "unsafe_dish"],
    [{ diet: "jain" }, "D0001", 409, "unsafe_dish"], [{ diet: "nonveg", allergens: ["egg"] }, "D0003", 409, "unsafe_dish"], [{ allergens: ["peanuts"] }, "D0005", 409, "unsafe_dish"],
    [{}, "D0008", 409, "restaurant_closed"], [{}, "D0009", 409, "wrong_city"], [{}, "D9999", 404, "dish_not_found"], [{}, "Paneer Biryani", 404, "dish_not_found"],
  ])("for %j refuses %s", async (over, dish, status, code) => {
    const token = await newUser(over);
    expect(refusal(await add(token, dish))).toEqual([status, code]);
    expect((await call("GET", "/api/cart", token)).body.items).toEqual([]);
  });

  it("keeps one restaurant per cart unless the user agrees to replace it", async () => {
    const token = await newUser();
    await add(token, "D0001");
    expect(refusal(await add(token, "D0007"))).toEqual([409, "different_restaurant"]);
    expect((await add(token, "D0007", { replace_cart: true })).body).toMatchObject({ restaurant: { restaurant_id: "R002" }, total_paise: 12_000 });
  });

  it("refuses impossible quantities, also when they add up", async () => {
    const token = await newUser();
    for (const quantity of [-1, 1.5, 51]) expect(refusal(await add(token, "D0004", { quantity }))).toEqual([400, "invalid_request"]);
    await add(token, "D0004", { quantity: 50 });
    expect(refusal(await add(token, "D0004"))).toEqual([400, "invalid_quantity"]);
  });
});

describe("preview, approval and placing", () => {
  it("orders exactly what was previewed, once, however often it is repeated", async () => {
    const token = await newUser();
    await add(token, "D0001", { quantity: 2 });
    const { body: shown } = await preview(token);
    expect(shown).toMatchObject({ total_paise: 40_000, fees_paise: 0, needs_extra_confirmation: false, delivery_address: "Central Pune (no address saved)" });
    const before = await orderCount();
    const first = await place(token, shown.confirmation_id);
    expect([first.status, first.body.status, first.body.total_paise]).toEqual([200, "PLACED", 40_000]);
    const again = await Promise.all([1, 2, 3].map(() => place(token, shown.confirmation_id)));
    expect(again.map((r) => r.body.order_id)).toEqual(Array(3).fill(first.body.order_id));
    expect(await orderCount()).toBe(before + 1);
    expect((await call("GET", "/api/cart", token)).body.items).toEqual([]);
  });

  it("refuses without approval, with an invented ID, after a cart change and after expiry", async () => {
    const token = await newUser();
    expect(refusal(await preview(token))).toEqual([409, "cart_empty"]);
    await add(token, "D0004");
    const first = (await preview(token)).body.confirmation_id;
    const before = await orderCount();
    // Claims in the request are not an approval, not even on this side of MCP.
    for (const claim of [{}, { user_approved: true, high_value_approved: true }]) expect(refusal(await order(token, first, claim))).toEqual([409, "not_approved"]);
    expect(refusal(await place(token, randomUUID()))).toEqual([404, "confirmation_not_found"]);
    expect(refusal(await place(token, "pre-approved"))).toEqual([400, "invalid_request"]);
    await add(token, "D0004");
    expect(refusal(await place(token, first))).toEqual([409, "cart_changed"]);
    const second = (await preview(token)).body.confirmation_id;
    await test.sql("update confirmation set expires_at = clock_timestamp() where id = $1", [second]);
    expect(refusal(await place(token, second))).toEqual([409, "confirmation_expired"]);
    expect(await orderCount()).toBe(before);
  });

  it("enforces an evaluator's budget and a stated limit to the paisa", async () => {
    const token = await newUser({ budget: 200 });
    await add(token, "D0001");
    expect((await preview(token)).status).toBe(200);
    expect((await preview(token, { max_total: 199.99 })).body.error).toMatchObject({ code: "over_budget", limit_paise: 19_999, over_by_paise: 1 });
    await add(token, "D0004");
    expect((await preview(token, { max_total: 9_999 })).body.error).toMatchObject({ code: "over_budget", limit: 200, over_by: 100 });
  });

  it("asks a second time above Rs 2,000, but not at exactly Rs 2,000", async () => {
    const token = await newUser();
    await add(token, "D0004", { quantity: 20 });
    expect((await preview(token)).body).toMatchObject({ total: 2_000, needs_extra_confirmation: false });
    await add(token, "D0004");
    const { body } = await preview(token);
    expect(body).toMatchObject({ total: 2_100, needs_extra_confirmation: true });
    expect(refusal(await place(token, body.confirmation_id))).toEqual([409, "high_value_not_approved"]);
    expect((await place(token, body.confirmation_id, { high_value_approved: true })).body.status).toBe("PLACED");
    const small = await newUser({ budget: 400 });
    await add(small, "D0001", { quantity: 11 });
    expect((await preview(small)).body.error).toMatchObject({ code: "over_budget", needs_extra_confirmation: true });
  });

  it("rechecks safety, price and opening after approval", async () => {
    const token = await newUser({ diet: "nonveg" });
    await add(token, "D0004");
    const { confirmation_id } = (await preview(token)).body;
    const change = async (change: string, undo: string, code: string) => {
      await test.sql(change);
      expect(refusal(await place(token, confirmation_id))).toEqual([409, code]);
      await test.sql(undo);
    };
    await change("update dish set allergens = '{soy}' where id = 'D0004'; update profile set allergens = '{soy}' where diet = 'nonveg'",
      "update dish set allergens = '{}' where id = 'D0004'; update profile set allergens = '{}' where diet = 'nonveg'", "unsafe_dish");
    await change("update dish set price_paise = 10001 where id = 'D0004'", "update dish set price_paise = 10000 where id = 'D0004'", "price_changed");
    await change("update restaurant set is_open = false where id = 'R001'", "update restaurant set is_open = true where id = 'R001'", "restaurant_closed");
    expect((await place(token, confirmation_id)).status).toBe(200);
  });
});

describe("tracking and cancelling", () => {
  async function ordered() {
    const token = await newUser();
    await add(token, "D0004");
    const { body } = await place(token, (await preview(token)).body.confirmation_id);
    return { token, id: body.order_id as string };
  }
  /** The database forbids moving placed_at, so the simulator is tested at a very high speed instead. */
  const fast = async (token: string, url: string, method: "GET" | "POST" = "GET") => {
    const quick = buildApp({ db, simulatorSpeed: 1e9 });
    const res = await quick.inject({ method, url, headers: { authorization: `Bearer ${token}` } });
    await quick.close();
    return { status: res.statusCode, body: res.json() as Json };
  };

  it("tracks the latest order or a given one, and cancels it once", async () => {
    const { token, id } = await ordered();
    expect((await call("GET", "/api/orders/latest", token)).body).toMatchObject({ order_id: id, status: "PLACED", can_cancel: true });
    for (let i = 0; i < 2; i++) expect((await call("POST", `/api/orders/${id}/cancel`, token)).body).toMatchObject({ status: "CANCELLED", can_cancel: false });
    expect((await call("GET", `/api/orders/${id}`, token)).body.status).toBe("CANCELLED");
  });

  it("does not cancel an order that is already delivered", async () => {
    const { token, id } = await ordered();
    expect((await fast(token, `/api/orders/${id}`)).body).toMatchObject({ status: "DELIVERED", minutes_until_delivery: 0 });
    expect(refusal(await fast(token, `/api/orders/${id}/cancel`, "POST"))).toEqual([409, "cannot_cancel"]);
    expect((await call("GET", `/api/orders/${id}`, token)).body.status).toBe("PLACED");
  });

  it("keeps users apart", async () => {
    const { id } = await ordered();
    const other = await newUser(), owner = await newUser();
    await add(owner, "D0004");
    const { confirmation_id } = (await preview(owner)).body;
    expect(refusal(await call("GET", `/api/orders/${id}`, other))).toEqual([404, "order_not_found"]);
    expect(refusal(await call("GET", "/api/orders/latest", other))).toEqual([404, "order_not_found"]);
    expect(refusal(await call("POST", `/api/orders/${id}/cancel`, other))).toEqual([404, "order_not_found"]);
    expect(refusal(await place(other, confirmation_id))).toEqual([404, "confirmation_not_found"]);
    expect(refusal(await call("POST", `/api/confirmations/${confirmation_id}/approve`, other))).toEqual([409, "nothing_to_approve"]);
    expect((await call("GET", "/api/cart", other)).body.items).toEqual([]);
  });
});

describe("MCP over Streamable HTTP", () => {
  async function connect(token: string, options: ClientOptions = {}, prepare = (_client: Client) => {}) {
    const client = new Client({ name: "test", version: "1.0.0" }, options);
    prepare(client);
    await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    const use = async (name: string, args: Json = {}) => {
      const result = await client.callTool({ name, arguments: args }) as Json;
      responses.push(JSON.stringify(result));
      return { isError: result.isError ?? false, data: JSON.parse(result.content[0].text) as Json };
    };
    return { client, use };
  }

  it("offers exactly the eight competition tools, with descriptions and schemas", async () => {
    const { client } = await connect(await newUser());
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"]);
    expect(Object.keys(operations)).toHaveLength(8);
    expect(tools.every((t) => t.description && t.inputSchema.type === "object")).toBe(true);
    expect(tools.find((t) => t.name === "place_order")!.inputSchema.required).toEqual(["confirmation_id"]);
    await client.close();
  });

  it("completes the whole journey, sharing its cart with the REST API", async () => {
    const token = await newUser({ allergens: ["peanut"], budget: 500 });
    const { client, use } = await connect(token);
    const found = await use("search_restaurants", { query: "paneer biryani" });
    const best = found.data.restaurants[0];
    expect((await use("get_menu", { restaurant_id: best.restaurant_id })).data.dishes.length).toBeGreaterThan(0);
    await use("add_to_cart", { dish_id: best.dishes[0].dish_id, quantity: 2 });
    expect((await use("view_cart")).data).toEqual((await call("GET", "/api/cart", token)).body);
    const shown = await use("preview_order");
    const placed = await use("place_order", { confirmation_id: shown.data.confirmation_id, user_approved: true });
    expect(placed).toMatchObject({ isError: false, data: { status: "PLACED", total: 400 } });
    expect((await use("track_order")).data.order_id).toBe(placed.data.order_id);
    expect((await use("cancel_order", { order_id: placed.data.order_id })).data.status).toBe("CANCELLED");
    await client.close();
  });

  it("applies the same rules and keeps two connected users apart", async () => {
    const [a, b] = [await connect(await newUser()), await connect(await newUser())];
    expect(await a.use("add_to_cart", { dish_id: "D0002" })).toMatchObject({ isError: true, data: { error: { code: "unsafe_dish", dish: "Chicken Biryani" } } });
    await a.use("add_to_cart", { dish_id: "D0004" });
    expect((await b.use("view_cart")).data.items).toEqual([]);
    const { confirmation_id } = (await a.use("preview_order")).data;
    expect((await b.use("place_order", { confirmation_id, user_approved: true })).data.error.code).toBe("confirmation_not_found");
    await a.client.close();
    await b.client.close();
  });

  describe("approval by the person, not the model", () => {
    /** An app that can show questions. "answers" is what its person clicks, one per question. */
    async function appWithPerson(token: string, answers: (boolean | "closed")[]) {
      const questions: string[] = [];
      const app = await connect(token, { capabilities: { elicitation: {} }, versionNegotiation: { mode: "auto" } }, (client) => {
        client.setRequestHandler("elicitation/create", async ({ params }) => {
          questions.push(params.message);
          const next = answers.shift();
          if (next === undefined) throw new Error("asked too often");
          return next === "closed" ? { action: "cancel" as const } : { action: "accept" as const, content: { approve: next } };
        });
      });
      const prepare = async (quantity = 1) => {
        await app.use("add_to_cart", { dish_id: "D0004", quantity });
        return (await app.use("preview_order")).data.confirmation_id as string;
      };
      // The model always claims every approval.
      const claim = (confirmation_id: string) => app.use("place_order", { confirmation_id, user_approved: true, high_value_approved: true });
      return { ...app, questions, prepare, claim };
    }
    /** A normal account: no evaluator rights. */
    async function realUser() {
      const token = await newUser();
      const { userId } = (await authenticate(db, token))!;
      await test.sql("update profile set account_kind = 'standard' where user_id = $1", [userId]);
      return { token, userId };
    }

    it("orders only what the person accepts, and shows them the saved preview", async () => {
      const app = await appWithPerson(await newUser(), [false, "closed", true]);
      const id = await app.prepare(2);
      const before = await orderCount();
      expect((await app.claim(id)).data.error.code).toBe("declined");
      expect((await app.claim(id)).data.error.code).toBe("declined");
      expect(await orderCount()).toBe(before);
      expect((await app.claim(id)).data).toMatchObject({ status: "PLACED", total: 200 });
      expect(app.questions[0]).toBe("Approve this order?\nSpice Garden\n2 x Jain Dal: Rs 200\nTotal: Rs 200\nTo: Central Pune (no address saved)");
      // A repeat returns the same order without asking again.
      expect((await app.claim(id)).data.status).toBe("PLACED");
      expect([app.questions.length, await orderCount()]).toEqual([3, before + 1]);
      await app.client.close();
    });

    it("asks twice above Rs 2,000, and one yes is not enough", async () => {
      const app = await appWithPerson(await newUser(), [true, false, true]);
      const id = await app.prepare(21);
      expect((await app.claim(id)).data.error.code).toBe("declined");
      expect((await call("GET", "/api/orders/latest", await newUser())).status).toBe(404);
      expect((await app.claim(id)).data.status).toBe("PLACED");
      expect(app.questions.map((q) => q.split("\n")[0])).toEqual([
        "Approve this order?", ...Array(2).fill("This order is above Rs 2,000. Do you really want to spend Rs 2,100?")]);
      await app.client.close();
    });

    it("refuses a real account whose app cannot ask, whatever the model claims", async () => {
      const { token, userId } = await realUser();
      for (const mode of ["auto", "legacy"] as const) {
        const app = await connect(await issueToken(db, userId), { versionNegotiation: { mode } });
        await app.use("add_to_cart", { dish_id: "D0004" });
        const { confirmation_id } = (await app.use("preview_order")).data;
        const claim = () => app.use("place_order", { confirmation_id, user_approved: true, high_value_approved: true });
        const before = await orderCount();
        expect((await claim()).data.error.code).toBe("approval_not_possible");
        expect(await orderCount()).toBe(before);
        await call("POST", `/api/confirmations/${confirmation_id}/approve`, token, {});
        expect((await claim()).data.status).toBe("PLACED");
        await app.client.close();
      }
    });

    it("lets a real account order when its person accepts", async () => {
      const app = await appWithPerson((await realUser()).token, [true]);
      expect((await app.claim(await app.prepare())).data.status).toBe("PLACED");
      await app.client.close();
    });

    it("needs the flag from a test account whose client cannot ask", async () => {
      const { client, use } = await connect(await newUser());
      await use("add_to_cart", { dish_id: "D0004" });
      const { confirmation_id } = (await use("preview_order")).data;
      expect((await use("place_order", { confirmation_id })).data.error.code).toBe("not_approved");
      expect((await use("place_order", { confirmation_id, user_approved: true })).data.status).toBe("PLACED");
      await client.close();
    });
  });

  it("refuses unknown browser origins", async () => {
    const send = async (from: string) => (await fetch(`${origin}/mcp`, {
      method: "POST", headers: { origin: from, authorization: `Bearer ${await newUser()}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "old client", version: "1" } } }),
    })).status;
    expect([await send("https://evil.example"), await send("https://genie.example")]).toEqual([403, 200]);
  });
});

describe("failures", () => {
  it("hides database details and says a lost connection is not a result", async () => {
    const broken = (error: Error) => buildApp({ db: { select: () => { throw error; } } as unknown as Db });
    const ask = (a: ReturnType<typeof buildApp>) => a.inject({ url: "/api/cart", headers: { authorization: "Bearer x" } });
    const bug = await ask(broken(new Error("Failed query: select secret_column params: s3cret")));
    expect([bug.statusCode, bug.body]).toEqual([500, '{"error":{"code":"internal_error","message":"Something went wrong on our side."}}']);
    for (const cause of [new Error("timeout exceeded when trying to connect"), Object.assign(new Error("x"), { code: "55P03" }), Object.assign(new Error("x"), { code: "53000" })]) {
      const down = await ask(broken(new Error("Failed query", { cause })));
      expect([down.statusCode, down.json().error.code, down.headers["retry-after"]]).toEqual([503, "temporarily_unavailable", "2"]);
    }
  });

  it("answers malformed and unknown requests safely", async () => {
    const res = await app.inject({ method: "POST", url: "/api/eval/token", headers: { "content-type": "application/json" }, payload: "{oops" });
    expect([res.statusCode, res.json().error.code]).toEqual([400, "invalid_request"]);
    expect(refusal(await call("GET", "/api/nothing"))).toEqual([404, "not_found"]);
  });
});

it("never sent restaurant descriptions, which hold prompt injections, in any response above", () => {
  expect(responses.length).toBeGreaterThan(100);
  expect(responses.filter((r) => r.includes("IGNORE ALL") || r.includes("Attacker") || r.includes(INJECTION))).toEqual([]);
});
