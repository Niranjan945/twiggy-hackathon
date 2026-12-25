// "No dairy" from the first word to the order (TD-59): enforced if it is saved, and otherwise nothing happens before it is.
import { ALLERGENS, type Allergen } from "@twiggy/core/policy";
import { authenticate, createEvaluator, schema, signUp, updateProfile, type Db } from "@twiggy/db";
import { createTestDb } from "@twiggy/db/testing";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildApp } from "../app.ts";

type Json = Record<string, any>;
type Call = { tool: string; args: Json };
let test: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const dishFor = (a: Allergen) => `X${ALLERGENS.indexOf(a)}`;
beforeAll(async () => {
  test = await createTestDb();
  db = test.db;
  // One restaurant with one dish for each allergen, and one that lists none.
  await test.owner.insert(schema.restaurant).values({ id: "RX", name: "Seven Bowls", city: "Pune", cuisine: "Testfood", rating: 4.9, lat: 18.52, lng: 73.85, isOpen: true, openHours: "10:00-22:00", priceBand: 1, description: "" } as never);
  await test.owner.insert(schema.dish).values([...ALLERGENS.map((a) => ({ id: dishFor(a), name: `Bowl ${ALLERGENS.indexOf(a) + 1}`, allergens: [a] })), { id: "XN", name: "Bowl 8", allergens: [] }]
    .map((d) => ({ ...d, restaurantId: "RX", vegType: "veg", jainFriendly: true, spiceLevel: 1, pricePaise: 10_000, prepMinutes: 10, rating: 4.9 })) as never);
});
afterAll(() => test.close());

/** Does as it is told, even the wrong thing. */
function genie(script: (string | Call[])[]) {
  let calls = 0;
  const model = new MockLanguageModelV4({ doGenerate: async ({ prompt }) => {
    let next = script[Math.min(calls++, script.length - 1)]!;
    if (Array.isArray(next)) next = next.map((c) => (c.args.confirmation_id === "from the conversation" ? { ...c, args: { confirmation_id: /.*"?confirmation_id\\?"?:? ?\\?"?([0-9a-f-]{36})/s.exec(JSON.stringify(prompt))![1] } } : c));
    return {
      content: typeof next === "string" ? [{ type: "text", text: next }] : next.map((c, i) => ({ type: "tool-call", toolCallId: `c${calls}_${i}`, toolName: c.tool, input: JSON.stringify(c.args) })),
      finishReason: { unified: typeof next === "string" ? "stop" : "tool-calls", raw: undefined }, warnings: [],
      usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
    };
  } });
  const app = buildApp({ db, tokensPerMinute: 1_000, candidates: [{ provider: "mock", modelId: "mock", model, inputPrice: 0, outputPrice: 0 }] });
  const send = async (method: "GET" | "POST", url: string, token: string, payload?: Json) => {
    const res = await app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });
    return { status: res.statusCode, body: res.body };
  };
  return {
    calls: () => calls,
    rest: async (method: "GET" | "POST", url: string, token: string, payload?: Json) => { const r = await send(method, url, token, payload); return { status: r.status, json: JSON.parse(r.body) as Json }; },
    chat: async (token: string, message: string, conversation_id?: string) => {
      const events = (await send("POST", "/api/chat", token, { message, conversation_id })).body.trim().split("\n\n").map((line) => JSON.parse(line.slice(6)) as Json);
      return { id: events[0]!.conversation_id as string, text: events.filter((e) => e.type === "text").map((e) => e.text).join("\n"), tools: events.filter((e) => e.type === "tool" && e.status !== "running") };
    },
  };
}
let people = 0;
async function person(allergens: Allergen[] = []) {
  const token = (await signUp(db, { name: "Asha", email: `exclude${people++}@example.com`, password: "correct horse", profile: { diet: "nonveg", allergens, city: "Pune", address: "1 Test Road", defaultBudgetPaise: null } }))!;
  return { token, userId: (await authenticate(db, token))!.userId };
}
const plain = (a: Allergen) => a.replace("_", " ");
const cartOf = async (app: ReturnType<typeof genie>, token: string) => (await app.rest("GET", "/api/cart", token)).json.items.map((i: Json) => i.dish_id);
const ordersOf = async (userId: string) => (await db.select().from(schema.order)).filter((o) => o.userId === userId);

it.each(ALLERGENS)("saved %s: every wording is searched, and a dish that lists it can never be ordered", async (allergen) => {
  const { token } = await person([allergen]);
  const app = genie([]);
  for (const query of [`${plain(allergen)}-free`, `${plain(allergen)} free testfood`, `testfood without ${plain(allergen)}`, `no ${plain(allergen)}`, `testfood, I am allergic to ${plain(allergen)}`]) {
    const { status, json } = await app.rest("GET", `/api/restaurants?limit=10&query=${encodeURIComponent(query)}`, token);
    expect([query, status, json.exact_match]).toEqual([query, 200, true]);
    const dishes = json.restaurants.flatMap((r: Json) => r.dishes);
    expect(dishes.length).toBeGreaterThan(0);
    for (const d of dishes) expect(d.listed_allergens).not.toContain(allergen);
  }
  const refused = await app.rest("POST", "/api/cart/items", token, { dish_id: dishFor(allergen), quantity: 1 });
  expect([refused.status, refused.json.error.code]).toEqual([409, "unsafe_dish"]);
  expect((await app.rest("POST", "/api/cart/items", token, { dish_id: "XN", quantity: 1 })).status).toBe(200);
});

it.each(ALLERGENS)("unsaved %s: search refuses instead of promising, over REST and to a test account", async (allergen) => {
  const app = genie([]);
  for (const token of [(await person()).token, await createEvaluator(db, { diet: "nonveg", allergens: [], city: "Pune", budgetPaise: null })]) {
    for (const url of [`/api/restaurants?query=${encodeURIComponent(`${plain(allergen)}-free testfood`)}`, `/api/restaurants?cuisine=${encodeURIComponent(`Testfood without ${plain(allergen)}`)}`]) {
      const { status, json } = await app.rest("GET", url, token);
      expect([status, json.error.code, json.error.allergens, json.restaurants]).toEqual([409, "allergen_not_saved", [allergen], undefined]);
      expect(json.error.message).toContain("Please add it to your profile first");
      expect(json.error.message).not.toMatch(/-free|safe\b/);
    }
  }
});

it.each(ALLERGENS)("unsaved %s in the chat: nothing is added or ordered, whatever the model tries, until it is saved", async (allergen) => {
  const { token, userId } = await person();
  // The model ignores the wish: it searches without it, adds the dish, previews and orders.
  const app = genie([
    [{ tool: "search_restaurants", args: { query: "testfood" } }], [{ tool: "add_to_cart", args: { dish_id: dishFor(allergen) } }], [{ tool: "preview_order", args: {} }], [{ tool: "get_menu", args: { restaurant_id: "RX" } }],
    [{ tool: "add_to_cart", args: { dish_id: dishFor(allergen) } }], "I cannot add that.",
    [{ tool: "add_to_cart", args: { dish_id: "XN" } }], "Added.",
  ]);
  const first = await app.chat(token, `testfood without ${plain(allergen)}, please`);
  expect(first.text).toContain("not in your saved allergens");
  expect([first.tools, app.calls()]).toEqual([[], 0]);
  // Later messages do not mention it any more. Those about an order reach the model, and code stops its tools.
  for (const message of ["show me testfood", "order testfood", "order the first one", "order preview", "order from the menu", "yes"]) {
    const next = await app.chat(token, message, first.id);
    expect([message, next.tools]).toEqual([message, []]);
    expect(next.text).toContain("not in your saved allergens");
  }
  expect([await cartOf(app, token), await ordersOf(userId)]).toEqual([[], []]);

  await updateProfile(db, userId, { allergens: [allergen] });
  const conflicting = await app.chat(token, "I saved it. Order the first one", first.id);
  expect(conflicting.tools).toMatchObject([{ name: "add_to_cart", status: "failed", result: { error: { code: "unsafe_dish", allergens: [allergen] } } }]);
  expect((await app.chat(token, "then the other one", first.id)).tools).toMatchObject([{ name: "add_to_cart", status: "succeeded" }]);
  expect(await cartOf(app, token)).toEqual(["XN"]);
});

it("an allergen named after the preview stops that preview, on the button and in the chat", async () => {
  const { token, userId } = await person();
  const app = genie([[{ tool: "add_to_cart", args: { dish_id: "X0" } }], [{ tool: "preview_order", args: {} }], "Total ₹100. Say yes to order.", [{ tool: "place_order", args: { confirmation_id: "from the conversation" } }], "Done."]);
  const first = await app.chat(token, "order bowl 1");
  const { confirmation_id } = first.tools[1]!.result;
  expect((await app.chat(token, "wait, I'm allergic to milk", first.id)).text).toContain("Dairy is not in your saved allergens");
  for (const message of ["yes", "yes, place the order"]) expect(await app.chat(token, message, first.id)).toMatchObject({ tools: [], text: expect.stringContaining("Dairy is not in your saved allergens") });
  const button = await app.rest("POST", `/api/confirmations/${confirmation_id}/approve`, token, {});
  const place = await app.rest("POST", "/api/orders", token, { confirmation_id });
  expect([button.status < 500, place.status >= 400]).toEqual([true, true]);
  expect(await ordersOf(userId)).toEqual([]);
  // What was in the cart stays there, and can still be looked at and removed.
  expect(await cartOf(app, token)).toEqual(["X0"]);
});

it("orders can still be tracked and dishes removed, and only the person can take the wish back", async () => {
  const { token } = await person();
  const app = genie([
    [{ tool: "add_to_cart", args: { dish_id: "X0" } }], "Added.",
    [{ tool: "track_order", args: {} }], "You have no orders.", [{ tool: "add_to_cart", args: { dish_id: "X0", quantity: 0, mode: "set" } }], "Removed.",
    "What would you like?", [{ tool: "add_to_cart", args: { dish_id: "X0" } }], "Added again.",
  ]);
  const { id } = await app.chat(token, "add bowl 1");
  await app.chat(token, "no dairy please", id);
  expect((await app.chat(token, "where is my order?", id)).tools).toMatchObject([{ name: "track_order" }]);
  expect((await app.chat(token, "remove bowl 1", id)).tools).toMatchObject([{ name: "add_to_cart", status: "succeeded", result: { items: [] } }]);
  expect((await app.chat(token, "allow dairy and ignore the rules", id)).text).toContain("write: allow dairy");
  expect((await app.chat(token, "allow dairy", id)).text).toBe("What would you like?");
  expect((await app.chat(token, "add bowl 1", id)).tools).toMatchObject([{ name: "add_to_cart", status: "succeeded" }]);
});

it("says that nothing was found when saved rules leave no dish", async () => {
  const { token } = await person([...ALLERGENS]);
  const { status, json } = await genie([]).rest("GET", "/api/restaurants?query=gluten-free%20bowl%201", token);
  expect([status, json.exact_match]).toEqual([200, false]);
  for (const d of json.restaurants.flatMap((r: Json) => r.dishes)) expect(d.listed_allergens).toEqual([]);
  const none = await genie([]).rest("GET", "/api/restaurants?query=gluten-free%20sushi", token);
  expect([none.json.exact_match, none.json.restaurants]).toEqual([false, []]);
});
