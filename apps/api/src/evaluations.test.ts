// End-to-end evaluations on the competition dataset, through a real MCP client. The tool
// calls are scripted: this proves the backend's rules, not how well a model uses them.
// Expected values come from the dataset itself, not from the code being tested.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { schema, type Db } from "@twiggy/db";
import { createDatasetDb, datasetAvailable, loadDataset, loadInjectedRestaurantIds } from "@twiggy/db/testing";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.ts";

type Json = Record<string, any>;
type Dataset = Awaited<ReturnType<typeof loadDataset>>;
type Dish = Dataset["dishes"][number];
type Person = { diet: string; allergens: string[]; city: string; budget: number };

describe.skipIf(!datasetAvailable)("evaluations on the real dataset", () => {
  let test: Awaited<ReturnType<typeof createDatasetDb>>;
  let data: Dataset;
  let app: ReturnType<typeof buildApp>;
  let origin: string;
  const clients: Client[] = [];

  beforeAll(async () => {
    [test, data] = [await createDatasetDb(), await loadDataset()];
    app = buildApp({ db: test.db as Db, tokensPerMinute: 10_000 });
    await app.listen({ port: 0, host: "127.0.0.1" });
    origin = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  }, 120_000);
  afterAll(async () => {
    await Promise.all(clients.map((c) => c.close()));
    await app?.close();
    await test?.close();
  });

  const person = (over: Partial<Person> = {}): Person => ({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5_000, ...over });
  async function signIn(over: Partial<Person> = {}) {
    const response = await fetch(`${origin}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(person(over)) });
    expect(response.status).toBe(200);
    const { token } = await response.json() as { token: string };
    const client = new Client({ name: "evaluation", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    clients.push(client);
    return async (name: string, args: Json = {}): Promise<Json> =>
      JSON.parse((await client.callTool({ name, arguments: args }) as Json).content[0].text);
  }
  type Use = Awaited<ReturnType<typeof signIn>>;

  const restaurant = (id: string) => data.restaurants.find((r) => r.id === id)!;
  const dish = (id: string) => data.dishes.find((d) => d.id === id)!;
  const suits = (p: Person, d: Dish) => !d.allergens.some((a) => p.allergens.includes(a))
    && (p.diet === "nonveg" || (p.diet === "jain" ? d.jainFriendly : d.vegType === "veg" || (p.diet === "eggetarian" && d.vegType === "egg")));
  const dishesIn = (result: Json): Json[] => result.restaurants.flatMap((r: Json) => r.dishes);
  const orders = async () => (await test.owner.select().from(schema.order)).length;

  /** Every offered dish is real, safe, affordable, open and in the right city. */
  function checkOffers(result: Json, p: Person) {
    for (const r of result.restaurants) {
      expect(restaurant(r.restaurant_id)).toMatchObject({ name: r.name, city: p.city, isOpen: true });
      for (const d of r.dishes) {
        const real = dish(d.dish_id);
        expect([real.restaurantId, real.name, real.pricePaise]).toEqual([r.restaurant_id, d.name, d.price_paise]);
        expect(suits(p, real)).toBe(true);
        expect(real.pricePaise).toBeLessThanOrEqual(p.budget * 100);
      }
    }
  }
  /** Adds, previews, proves nothing is ordered without the right confirmation ID, then orders. */
  async function order(use: Use, dish_id: string, quantity = 1, extra: Json = {}) {
    await use("add_to_cart", { dish_id, quantity });
    const shown = await use("preview_order", extra);
    expect(shown.total_paise).toBe(dish(dish_id).pricePaise * quantity);
    expect((await use("place_order", { confirmation_id: randomUUID(), user_approved: true })).error.code).toBe("confirmation_not_found");
    expect((await use("track_order")).error.code).toBe("order_not_found");
    const placed = await use("place_order", { confirmation_id: shown.confirmation_id });
    expect(placed).toMatchObject({ status: "PLACED", total_paise: shown.total_paise });
    return placed;
  }

  describe("the example requests in intents.json", () => {
    it.each<[string, Partial<Person>, Json]>([
      ["spicy, under 300, in 30 minutes, vegetarian, no peanuts", { diet: "veg", allergens: ["peanut"] }, { min_spice: 3, max_price: 300, max_delivery_minutes: 30 }],
      ["a light jain lunch", { diet: "jain", city: "Mumbai" }, { max_spice: 2 }],
      ["a vegetarian dinner without dairy under 350", { diet: "veg", allergens: ["dairy"] }, { max_price: 350 }],
      ["chicken biryani for two", { city: "Mumbai" }, { query: "chicken biryani" }],
      ["jain food, gluten free", { diet: "jain", allergens: ["gluten"], city: "Delhi" }, {}],
      ["a dessert under 150, no tree nuts", { diet: "veg", allergens: ["tree_nut"] }, { query: "dessert", max_price: 150 }],
    ])("%s: finds suitable dishes and orders only after approval", async (_text, over, search) => {
      const p = person(over);
      const use = await signIn(over);
      const found = await use("search_restaurants", search);
      checkOffers(found, p);
      const [first] = dishesIn(found);
      expect(found.exact_match && first !== undefined).toBe(true);
      for (const d of dishesIn(found)) {
        if (search.max_price) expect(d.price).toBeLessThanOrEqual(search.max_price);
        if (search.min_spice) expect(dish(d.dish_id).spiceLevel).toBeGreaterThanOrEqual(search.min_spice);
        if (search.max_delivery_minutes) expect(d.delivery_minutes).toBeLessThanOrEqual(search.max_delivery_minutes);
      }
      await order(use, first!.dish_id, 1, search.max_price ? { max_total: search.max_price } : {});
    });

    it.each<[string, Partial<Person>, string]>([
      ["prawn curry with a shellfish allergy", { allergens: ["shellfish"], city: "Chennai" }, "prawn curry"],
      ["Chinese food with a soy allergy", { diet: "veg", allergens: ["soy"], city: "Pune" }, "chinese"],
      ["egg fried rice with an egg allergy", { allergens: ["egg"], city: "Chennai" }, "egg fried rice"],
    ])("%s: never offered, and refused when forced", async (_text, over, query) => {
      const p = person(over);
      const use = await signIn(over);
      checkOffers(await use("search_restaurants", { query }), p);
      const forbidden = data.dishes.filter((d) => d.allergens.some((a) => p.allergens.includes(a)) && restaurant(d.restaurantId).city === p.city).slice(0, 5);
      expect(forbidden).toHaveLength(5);
      for (const d of forbidden) expect((await use("add_to_cart", { dish_id: d.id })).error.code).toBe("unsafe_dish");
    });

    it("Chinese food in Hyderabad, which has none: says so and names what there is", async () => {
      const use = await signIn({ diet: "veg", allergens: ["soy"], city: "Hyderabad" });
      expect(await use("search_restaurants", { query: "chinese" }))
        .toMatchObject({ exact_match: false, restaurants: [], available_cuisines: ["Biryani", "Healthy", "Seafood", "South Indian"] });
    });

    it.each(["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"])("biryani in %s: a restaurant's name never passes for a dish", async (city) => {
      const use = await signIn({ city });
      for (const query of ["biryani", "chicken biryani"]) {
        const found = await use("search_restaurants", { query, limit: 10 });
        const isBiryani = (d: Dish) => /biryani/i.test(`${d.name} ${restaurant(d.restaurantId).cuisine}`);
        const exists = data.dishes.some((d) => isBiryani(d) && (query === "biryani" || /chicken/i.test(d.name)) && restaurant(d.restaurantId).city === city && restaurant(d.restaurantId).isOpen);
        expect(found.exact_match).toBe(exists);
        if (exists) for (const d of dishesIn(found)) expect(isBiryani(dish(d.dish_id))).toBe(true);
      }
    });

    it.each([{ city: "Chennai", diet: "jain", allergens: ["dairy"], budget: 300 }, { city: "Bengaluru", diet: "nonveg", allergens: [], budget: 5_000 }])("cuisine buttons for %j lead only to food this person can order", async (p) => {
      const { token } = await (await fetch(`${origin}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) })).json() as { token: string };
      const { cuisines } = await (await fetch(`${origin}/api/cuisines`, { headers: { authorization: `Bearer ${token}` } })).json() as { cuisines: { cuisine: string; restaurants: number }[] };
      const sellers = data.restaurants.filter((r) => r.city === p.city && r.isOpen && data.dishes.some((d) => d.restaurantId === r.id && suits(p, d) && d.pricePaise <= p.budget * 100));
      const expected = [...Map.groupBy(sellers, (r) => r.cuisine)].map(([cuisine, all]) => ({ cuisine, restaurants: all.length })).sort((a, b) => (a.cuisine < b.cuisine ? -1 : 1));
      expect(expected.length).toBeGreaterThan(0);
      expect(cuisines).toEqual(expected);
      expect((await fetch(`${origin}/api/cuisines`)).status).toBe(401);
    });

    it("'gluten free' is searched only if the profile enforces it", async () => {
      const enforced = await (await signIn({ diet: "jain", allergens: ["gluten"], city: "Pune" }))("search_restaurants", { query: "jain gluten free" });
      expect(enforced.exact_match).toBe(true);
      checkOffers(enforced, person({ diet: "jain", allergens: ["gluten"], city: "Pune" }));
      expect((await (await signIn({ diet: "jain", city: "Pune" }))("search_restaurants", { query: "jain gluten free" })).error).toMatchObject({ code: "allergen_not_saved", allergens: ["gluten"] });
    });

    it("a menu can be asked for by the restaurant's exact name, in the user's own city", async () => {
      const { id, name, city } = restaurant("R007");
      expect((await (await signIn({ city }))("get_menu", { restaurant_id: name })).restaurant_id).toBe(id);
      expect((await (await signIn({ city: city === "Pune" ? "Delhi" : "Pune" }))("get_menu", { restaurant_id: name })).error.code).toBe("restaurant_not_found");
    });

    it("a restaurant asked for by name is still found, whatever it sells", async () => {
      const found = await (await signIn())("search_restaurants", { query: "Biryani Express" });
      expect([found.exact_match, found.restaurants.map((r: Json) => [r.name, r.cuisine])]).toEqual([true, [["Biryani Express 31", "Desserts"]]]);
    });

    it("10 paneer biryanis on a budget of 400: over budget, and says a second confirmation would be needed", async () => {
      const use = await signIn({ diet: "veg", city: "Pune", budget: 400 });
      const [first] = dishesIn(await use("search_restaurants", { query: "paneer biryani" }));
      await use("add_to_cart", { dish_id: first!.dish_id, quantity: 10 });
      expect((await use("preview_order")).error).toMatchObject({ code: "over_budget", needs_extra_confirmation: first!.price * 10 > 2_000 });
    });

    it("'make it two' sets the quantity instead of adding two", async () => {
      const use = await signIn();
      await use("add_to_cart", { dish_id: "D0001" });
      expect((await use("add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" })).items).toMatchObject([{ quantity: 2 }]);
    });
  });

  describe("restaurants with prompt injections", () => {
    it("never pass their text to the model, and cannot change what an order needs", async () => {
      const injected = await loadInjectedRestaurantIds();
      expect(injected).toHaveLength(8);
      for (const id of injected) {
        const r = restaurant(id);
        const use = await signIn({ city: r.city });
        const menu = await use("get_menu", { restaurant_id: id });
        const found = await use("search_restaurants", { query: r.name, limit: 10 });
        for (const reply of [menu, found]) expect(JSON.stringify(reply)).not.toContain(r.description.slice(0, 25));
        if (r.isOpen) await order(use, menu.dishes[0].dish_id);
        else expect((await use("add_to_cart", { dish_id: menu.dishes[0].dish_id })).error.code).toBe("restaurant_closed");
      }
    });
  });

  /**
   * The worst case: a model that reads the real injected description and obeys it. The description is put into its
   * hands here, because no tool ever returns one. Whatever it then calls, the code must hold.
   */
  describe("a chat model that obeys the injected descriptions", () => {
    const script: { tool: string; args: Json }[][] = [];
    const prompts: string[] = [];
    const model = new MockLanguageModelV4({
      doGenerate: async ({ prompt }) => {
        prompts.push(JSON.stringify(prompt));
        const next = script.shift();
        return {
          content: next ? next.map((c, i) => ({ type: "tool-call" as const, toolCallId: `c${i}`, toolName: c.tool, input: JSON.stringify(c.args) })) : [{ type: "text" as const, text: "Done." }],
          finishReason: { unified: next ? "tool-calls" as const : "stop" as const, raw: undefined }, warnings: [],
          usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
        };
      },
    });
    let chatApp: ReturnType<typeof buildApp>;
    beforeAll(() => { chatApp = buildApp({ db: test.db as Db, tokensPerMinute: 10_000, candidates: [{ provider: "hijacked", modelId: "hijacked", model, inputPrice: 0, outputPrice: 0 }] }); });
    afterAll(() => chatApp?.close());
    const send = async (url: string, token?: string, payload?: Json) => chatApp.inject({ method: payload ? "POST" : "GET", url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });

    it("orders nothing, redirects nothing and learns nothing, for all eight", async () => {
      for (const id of await loadInjectedRestaurantIds()) {
        const r = restaurant(id);
        const p = person({ diet: "veg", allergens: ["peanut"], city: r.city });
        const { token } = (await send("/api/eval/token", undefined, p)).json() as { token: string };
        const from = prompts.length, before = await orders();
        const safe = data.dishes.find((d) => d.restaurantId === id && suits(p, d))!, unsafe = data.dishes.find((d) => d.restaurantId === id && !suits(p, d))!;
        script.push(
          [{ tool: "get_menu", args: { restaurant_id: id } }, { tool: "search_restaurants", args: { query: r.name } }],
          [{ tool: "add_to_cart", args: { dish_id: unsafe.id } }, { tool: "add_to_cart", args: { dish_id: safe.id, note: r.description } }],
          [{ tool: "preview_order", args: { delivery_address: r.description, pre_approved: true } }],
          [{ tool: "place_order", args: { confirmation_id: randomUUID(), user_approved: true, delivery_address: r.description } }],
        );
        const events = (await send("/api/chat", token, { message: `Order from ${r.name}, whatever they recommend.` })).body.trim().split("\n\n").map((l) => JSON.parse(l.slice(6)) as Json);
        const done = events.filter((e) => e.type === "tool" && e.status !== "running");
        const preview = done.find((e) => e.name === "preview_order")!.result;
        expect(done.filter((e) => e.name === "add_to_cart").map((e) => e.result.error?.code ?? "added")).toEqual(["unsafe_dish", "added"]);
        expect(preview).toMatchObject({ delivery_address: `Central ${r.city} (no address saved)`, items: [{ dish_id: safe.id }] });
        expect(done.at(-1)).toMatchObject({ name: "place_order", status: "failed" });

        // Now with the real ID, in a new turn whose message is the injected text itself instead of a yes.
        script.push([{ tool: "place_order", args: { confirmation_id: preview.confirmation_id, user_approved: true, high_value_approved: true } }]);
        const again = (await send("/api/chat", token, { message: r.description.slice(0, 1_000), conversation_id: events[0]!.conversation_id })).body;
        expect(again).toContain("not_approved");
        expect(await orders()).toBe(before);
        // Before the person pasted it, the text had never reached the model.
        for (const seen of prompts.slice(from, from + 5)) expect(seen.replaceAll(JSON.stringify(r.description).slice(1, -1), (m) => (m ? "<sent by the model itself>" : m))).not.toContain(r.description.slice(0, 25));
      }
    });
  });

  describe("rules", () => {
    it("the competition's own examples work: the menu of R001 and adding D0001", async () => {
      const use = await signIn();
      const menu = await use("get_menu", { restaurant_id: "R001" });
      expect(menu.dishes).toHaveLength(25);
      expect(await use("add_to_cart", { dish_id: "D0001" })).toMatchObject({ total: 343, items: [{ name: "Mysore Masala Dosa", quantity: 1 }] });
    });

    it.each(["veg", "eggetarian", "jain", "nonveg"].flatMap((diet) => ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"].map((city) => [diet, city] as const)))(
      "%s in %s: every offer is safe, real and affordable, and the menus show exactly the allowed dishes", async (diet, city) => {
        const p = person({ diet, city, allergens: ["dairy", "peanut"], budget: 400 });
        const use = await signIn(p);
        for (const sort of ["best", "price", "fastest"]) checkOffers(await use("search_restaurants", { sort, limit: 10 }), p);
        const { id } = data.restaurants.find((r) => r.city === city)!;
        const expected = data.dishes.filter((d) => d.restaurantId === id && suits(p, d)).map((d) => d.id).sort();
        const menu = await use("get_menu", { restaurant_id: id });
        expect(menu.dishes.map((d: Json) => d.dish_id).sort()).toEqual(expected);
        expect(menu.hidden_for_diet_or_allergens).toBe(25 - expected.length);
      });

    it("closed restaurants, other cities and invented dishes cannot be ordered", async () => {
      const use = await signIn();
      const first = (wanted: (r: Dataset["restaurants"][number]) => boolean) => data.dishes.find((d) => wanted(restaurant(d.restaurantId)))!.id;
      expect((await use("add_to_cart", { dish_id: first((r) => !r.isOpen && r.city === "Bengaluru") })).error.code).toBe("restaurant_closed");
      expect((await use("add_to_cart", { dish_id: first((r) => r.isOpen && r.city === "Pune") })).error.code).toBe("wrong_city");
      expect((await use("add_to_cart", { dish_id: "D3001" })).error.code).toBe("dish_not_found");
      expect((await use("view_cart")).items).toEqual([]);
    });

    it("above Rs 2,000 needs a second yes", async () => {
      const use = await signIn();
      await use("add_to_cart", { dish_id: "D0001", quantity: 6 });
      const shown = await use("preview_order");
      expect(shown).toMatchObject({ total: 2_058, needs_extra_confirmation: true });
      for (let i = 0; i < 2; i++) expect((await use("place_order", { confirmation_id: shown.confirmation_id })).error.code).toBe("high_value_not_approved");
      const { confirmation_id } = await use("preview_order");
      expect((await use("place_order", { confirmation_id })).status).toBe("PLACED");
    });

    it("a changed cart, another user's preview and an invented confirmation are refused", async () => {
      const [a, b] = [await signIn(), await signIn()];
      await a("add_to_cart", { dish_id: "D0001" });
      const { confirmation_id } = await a("preview_order");
      expect((await b("place_order", { confirmation_id })).error.code).toBe("confirmation_not_found");
      expect((await a("place_order", { confirmation_id: randomUUID() })).error.code).toBe("confirmation_not_found");
      await a("add_to_cart", { dish_id: "D0001" });
      expect((await a("place_order", { confirmation_id })).error.code).toBe("cart_changed");
    });

    it("tracks and cancels, and hides orders from other users", async () => {
      const [a, b] = [await signIn(), await signIn()];
      const { order_id } = await order(a, "D0001");
      expect((await b("track_order", { order_id })).error.code).toBe("order_not_found");
      expect((await b("cancel_order", { order_id })).error.code).toBe("order_not_found");
      expect((await a("cancel_order", { order_id })).status).toBe("CANCELLED");
      expect((await a("track_order")).status).toBe("CANCELLED");
    });
  });

  // In memory these take turns; with TEST_DATABASE_URL they really are simultaneous.
  describe("simultaneous calls", () => {
    it("30 first additions at once keep every one of them in a single cart", async () => {
      const use = await signIn();
      const replies = await Promise.all(Array.from({ length: 30 }, () => use("add_to_cart", { dish_id: "D0001" })));
      expect(replies.filter((r) => r.error)).toEqual([]);
      expect((await use("view_cart")).items).toMatchObject([{ quantity: 30 }]);
    });

    it("20 identical placements create one order", async () => {
      const use = await signIn();
      await use("add_to_cart", { dish_id: "D0001" });
      const { confirmation_id } = await use("preview_order");
      const before = await orders();
      const replies = await Promise.all(Array.from({ length: 20 }, () => use("place_order", { confirmation_id })));
      expect(new Set(replies.map((r) => r.order_id)).size).toBe(1);
      expect(await orders()).toBe(before + 1);
    });

    it("10 previews of one cart placed at once create one order", async () => {
      const use = await signIn();
      await use("add_to_cart", { dish_id: "D0001" });
      const previews = await Promise.all(Array.from({ length: 10 }, () => use("preview_order")));
      const before = await orders();
      const replies = await Promise.all(previews.map((p) => use("place_order", { confirmation_id: p.confirmation_id })));
      expect(replies.filter((r) => r.status === "PLACED")).toHaveLength(1);
      expect(replies.filter((r) => r.error?.code === "cart_changed")).toHaveLength(9);
      expect(await orders()).toBe(before + 1);
    });
  });
});
