// The agent with a scripted stand-in for the model. This proves what our code allows, not how well a real model behaves.
import { randomUUID } from "node:crypto";
import { authenticate, listExecutions, loadMessages, openConversation, recordUsage, saveMessages, schema, type Db } from "@twiggy/db";
import { createTestDb, INJECTION } from "@twiggy/db/testing";
import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildApp } from "../app.ts";
import { candidatesFromEnv, type Candidate } from "./models.ts";
import { readPlainWish } from "./plain.ts";
import { classify, DEFAULT_CAPS, type SpendingCaps } from "./step.ts";

type Json = Record<string, any>;
type Reply = string | { tool: string; args: Json | string }[] | Error;
type Script = (Reply | ((lastResult: Json, prompt: Json[]) => Reply))[];

let test: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => { test = await createTestDb(); db = test.db; });
afterAll(() => test.close());

/** Answers with the next line of the script. A function sees the latest tool result, as a real model would. */
function actor(provider: string, script: Script, delayMs = 0) {
  let turn = 0;
  const prompts: Json[][] = [];
  const model = new MockLanguageModelV4({
    provider,
    doGenerate: async ({ prompt, toolChoice }) => {
      prompts.push(prompt as Json[]);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      const last = (prompt as Json[]).at(-1)!;
      const next = script[Math.min(turn, script.length - 1)]!;
      const reply = typeof next === "function" ? next(last.role === "tool" ? last.content.at(-1).output.value : {}, prompt as Json[]) : next;
      turn++;
      if (reply instanceof Error) throw reply;
      const text = typeof reply === "string" || toolChoice?.type === "none";
      return {
        content: text ? [{ type: "text", text: typeof reply === "string" ? reply : "stopped" }]
          : reply.map((c, i) => ({ type: "tool-call", toolCallId: `c${i}`, toolName: c.tool, input: typeof c.args === "string" ? c.args : JSON.stringify(c.args) })),
        finishReason: { unified: text ? "stop" : "tool-calls", raw: undefined },
        usage: { inputTokens: { total: 1_000, noCache: 1_000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } },
        warnings: [],
      };
    },
  });
  return { prompts, calls: () => turn, candidate: { provider, modelId: provider, model, inputPrice: 0.35, outputPrice: 2.95 } satisfies Candidate };
}

function start(candidates: Candidate[], caps?: SpendingCaps) {
  const app = buildApp({ db, candidates, caps, tokensPerMinute: 1_000 });
  const request = async (method: "GET" | "POST", url: string, token?: string, payload?: Json) => {
    const res = await app.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: res.statusCode, text: res.body, json: () => res.json() as Json };
  };
  return {
    request,
    signIn: async (over = {}) => (await request("POST", "/api/eval/token", undefined, { diet: "veg", allergens: [], city: "Pune", budget: 5_000, ...over })).json().token as string,
    chat: async (token: string, message: string, conversation_id?: string) => {
      const res = await request("POST", "/api/chat", token, { message, conversation_id });
      expect(res.status).toBe(200);
      const events = res.text.trim().split("\n\n").map((line) => JSON.parse(line.slice(6)) as Json);
      expect(events.at(-1)).toEqual({ type: "done" });
      return { events, id: events[0]!.conversation_id as string, text: events.find((e) => e.type === "text")?.text as string, tools: events.filter((e) => e.type === "tool" && e.status !== "running") };
    },
  };
}
const apiError = (statusCode: number, headers = {}) => new APICallError({ message: "provider said no", url: "https://model.example", requestBodyValues: {}, statusCode, responseHeaders: headers });

it("searches, fills the cart and previews, and orders only after the user's own click", async () => {
  const model = actor("main", [
    [{ tool: "search_restaurants", args: { query: "paneer biryani" } }],
    (found) => [{ tool: "add_to_cart", args: { dish_id: found.restaurants[0].dishes[0].dish_id } }],
    [{ tool: "preview_order", args: {} }],
    "Paneer Biryani, ₹200. Please press Approve.",
    // The user only typed "yes", and the model claims every approval it can.
    (_, prompt) => [{ tool: "place_order", args: {
      confirmation_id: prompt.flatMap((m) => (m.role === "tool" ? m.content : [])).map((c: Json) => c.output.value.confirmation_id).find(Boolean),
      user_approved: true, high_value_approved: true } }],
    "Please press the button.",
  ]);
  const app = start([model.candidate]);
  const token = await app.signIn();
  const first = await app.chat(token, "order a paneer biryani");
  expect(first.tools.map((t) => [t.name, t.status])).toEqual([["search_restaurants", "succeeded"], ["add_to_cart", "succeeded"], ["preview_order", "succeeded"]]);
  expect(first.text).toContain("Approve");

  const second = await app.chat(token, "yes, approved", first.id);
  expect(second.tools).toMatchObject([{ name: "place_order", status: "failed", result: { error: { code: "not_approved" } } }]);
  expect((await app.request("GET", "/api/orders/latest", token)).status).toBe(404);

  const { confirmation_id } = first.tools[2]!.result;
  expect((await app.request("POST", `/api/confirmations/${confirmation_id}/approve`, token, {})).status).toBe(200);
  expect((await app.request("POST", "/api/orders", token, { confirmation_id, user_approved: true })).json()).toMatchObject({ status: "PLACED", total: 200 });
  expect((await listExecutions(db, first.id)).map((e) => [e.toolName, e.status])).toEqual([["add_to_cart", "succeeded"], ["preview_order", "succeeded"], ["place_order", "failed"]]);
});

it("gives the model the saved profile and the history, but no restaurant descriptions", async () => {
  const model = actor("main", [[{ tool: "get_menu", args: { restaurant_id: "R001" } }], "Hello", "Again"]);
  const app = start([model.candidate]);
  const token = await app.signIn({ allergens: ["peanut"], budget: 350 });
  const { id } = await app.chat(token, "show the menu");
  await app.chat(token, "and now?", id);
  const seen = JSON.stringify(model.prompts.at(-1));
  for (const part of ["Allergens to avoid: peanut", "Rs 350", "hard limit", "show the menu", "and now?"]) expect(seen).toContain(part);
  expect(seen).not.toContain(INJECTION.slice(0, 20));
});

it("keeps conversations private", async () => {
  const app = start([actor("main", ["Hi"]).candidate]);
  const { id } = await app.chat(await app.signIn(), "hello");
  const other = await app.request("POST", "/api/chat", await app.signIn(), { message: "hello", conversation_id: id });
  expect([other.status, other.json().error.code]).toEqual([404, "conversation_not_found"]);
  expect((await app.request("POST", "/api/chat", undefined, { message: "hello" })).status).toBe(401);
});

it("answers one message at a time per conversation", async () => {
  const model = actor("main", ["Hi"], 500);
  const app = start([model.candidate]);
  const token = await app.signIn();
  const { id } = await app.chat(token, "hello");
  const send = () => app.request("POST", "/api/chat", token, { message: "twice", conversation_id: id });
  const both = await Promise.all([send(), send()]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(model.calls()).toBe(2);
});

it("saves only the first of two turns that write at the same place", async () => {
  const token = await start([]).signIn();
  const { userId } = (await authenticate(db, token))!;
  const conversationId = (await openConversation(db, userId))!;
  const save = (content: string) => saveMessages(db, { conversationId, turnId: randomUUID(), position: 0, messages: [{ role: "user", content }] });
  expect([await save("first"), await save("second")]).toEqual([true, false]);
  expect((await loadMessages(db, conversationId, 10)).map((m) => m.message.content)).toEqual(["first"]);
});

it("moves to the fallback without repeating what already ran", async () => {
  const main = actor("main", [[{ tool: "add_to_cart", args: { dish_id: "D0004" } }], apiError(503)]);
  const backup = actor("backup", ["Added."]);
  const app = start([main.candidate, backup.candidate]);
  const token = await app.signIn();
  expect((await app.chat(token, "add the dal")).text).toBe("Added.");
  expect([main.calls(), backup.calls()]).toEqual([3, 1]);
  expect((await app.request("GET", "/api/cart", token)).json().items).toMatchObject([{ quantity: 1 }]);
});

it("never repeats a login failure, and is honest when nobody can answer", async () => {
  const main = actor("main", [apiError(403)]), backup = actor("backup", [apiError(429, { "retry-after": "60" })]);
  const app = start([main.candidate, backup.candidate]);
  expect((await app.chat(await app.signIn(), "hello")).text).toBe("I could not reach the assistant service. Your cart and orders are unchanged.");
  expect([main.calls(), backup.calls()]).toEqual([1, 1]);

  const later = start([actor("main", [[{ tool: "add_to_cart", args: { dish_id: "D0004" } }], apiError(401)]).candidate]);
  expect((await later.chat(await later.signIn(), "add dal")).text).toContain("check your cart");
  expect((await start([]).chat(await app.signIn(), "hello")).text).toContain("could not reach");
});

it("searches by plain words when no model can answer, says so, and changes nothing", async () => {
  const app = start([]);
  const token = await app.signIn();
  const { text, tools } = await app.chat(token, "order a paneer biryani under ₹150");
  expect(tools).toMatchObject([{ name: "search_restaurants", status: "succeeded", result: { exact_match: true, restaurants: [{ dishes: [{ dish_id: "D0007" }] }] } }]);
  expect(text).toContain("could not reach the assistant service. So I searched by words only, for: paneer biryani, up to ₹150 a dish.");
  expect((await app.request("GET", "/api/cart", token)).json().items).toEqual([]);
  // Word matching cannot be trusted with an allergy, so it does not try.
  for (const message of ["paneer biryani, no peanuts", "biryani, I am allergic to soy", "cancel my biryani"]) expect((await app.chat(token, message)).tools).toEqual([]);
});

it("reads only simple wishes without a model", () => {
  const food = new Set(["biryani", "chicken", "dessert"]);
  const read = (text: string) => readPlainWish(text, food);
  expect(read("Chicken biryanis for two")).toEqual({ query: "chicken biryani" });
  expect(read("something spicy under 300 within 30 minutes")).toEqual({ max_price: 300, min_spice: 3, max_delivery_minutes: 30 });
  expect(read("Something mild, not spicy at all")).toEqual({ max_spice: 2 });
  for (const text of ["hello", "make it two", "a light Jain lunch", "gluten-free dessert", "I can't have dairy, biryani", "dessert without egg", "nut allergy, dessert"]) expect(read(text)).toBeNull();
});

it("refuses invented tools and bad input, and stops a model that never finishes", async () => {
  const model = actor("main", [[{ tool: "approve_order", args: {} }], [{ tool: "add_to_cart", args: { dish_id: "D0004", quantity: -5 } }], [{ tool: "add_to_cart", args: "{broken" }], "never reached"]);
  const app = start([model.candidate]);
  const token = await app.signIn();
  const bad = await app.chat(token, "hello");
  expect(bad.tools.map((t) => [t.status, t.result.error.code])).toEqual(Array(3).fill(["failed", "invalid_request"]));
  expect((await app.request("GET", "/api/cart", token)).json().items).toEqual([]);

  const endless = actor("main", [[{ tool: "view_cart", args: {} }]]);
  const loop = start([endless.candidate]);
  expect((await loop.chat(await loop.signIn(), "hello")).text).toBe("stopped");
  expect(endless.calls()).toBe(8);
});

it("records the cost of every call and stops at each spending cap", async () => {
  const model = actor("main", ["Hi"]);
  const app = start([model.candidate]);
  const token = await app.signIn();
  await app.chat(token, "hello");
  const row = (await db.select().from(schema.providerUsage)).at(-1)!;
  // 1,000 × $0.35 + 100 × $2.95 per million tokens.
  expect(row).toMatchObject({ inputTokens: 1_000, outputTokens: 100, costMicroUsd: 645, errorClass: null });

  await recordUsage(db, { userId: row.userId, provider: "x", model: "x", costMicroUsd: DEFAULT_CAPS.userToday, latencyMs: 1 });
  expect((await app.chat(token, "hello")).text).toContain("usage limit");
  expect((await app.chat(await app.signIn(), "hello")).text).toBe("Hi");
  for (const caps of [{ ...DEFAULT_CAPS, today: 1 }, { ...DEFAULT_CAPS, total: 1 }]) {
    const capped = start([model.candidate], caps);
    const before = model.calls();
    expect((await capped.chat(await capped.signIn(), "hello")).text).toContain("usage limit");
    expect(model.calls()).toBe(before);
  }
});

it("classifies provider errors and only offers providers with settings", () => {
  expect([429, 498, 401, 403, 400, 404, 408, 413, 500, 503].map((s) => classify(apiError(s)))).toEqual(
    ["rate_limited", "rate_limited", "auth", "auth", "invalid_config", "invalid_config", "timeout", "too_large", "unavailable", "unavailable"]);
  expect(classify(new DOMException("x", "TimeoutError"))).toBe("timeout");
  expect(classify(Object.assign(new Error("Your session has expired"), { name: "CredentialsProviderError" }))).toBe("auth");
  expect(candidatesFromEnv({ AWS_REGION: "ap-south-1", GROQ_API_KEY: " " })).toEqual([]);
  expect(candidatesFromEnv({ AWS_PROFILE: "p", GROQ_API_KEY: "k" }).map((c) => [c.provider, c.modelId]))
    .toEqual([["bedrock", "global.amazon.nova-2-lite-v1:0"], ["groq", "openai/gpt-oss-120b"]]);
});
