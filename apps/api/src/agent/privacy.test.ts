// What reaches an AI provider. The main test reads the HTTP request that the real Bedrock library would send.
import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { authenticate, loadMessages, openConversation, saveMessages, schema, signUp, type Db } from "@twiggy/db";
import { createTestDb } from "@twiggy/db/testing";
import type { ModelMessage } from "ai";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { z } from "zod";
import { operations } from "../operations.ts";
import { DEFAULT_CAPS } from "./step.ts";
import { forPerson, maskFor, outbound, SAVED_ADDRESS, TOOL_FIELDS } from "./privacy.ts";
import { runTurn, type TurnEvent } from "./turn.ts";

type Json = Record<string, any>;
let test: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => { test = await createTestDb(); db = test.db; });
afterAll(() => test.close());

const ADDRESS = "Flat 7B, 12 Lake Road, Kothrud";
const OLD_ADDRESS = "99 Hill View, Baner";
let people = 0;
const person = async (address: string | null = ADDRESS) => {
  const token = (await signUp(db, {
    name: "Ashalata Kulkarni", email: `ashalata${people++}@example.com`, password: "correct horse",
    profile: { diet: "veg", allergens: ["peanut"], city: "Pune", address, defaultBudgetPaise: 500_000 },
  }))!;
  return { token, account: (await authenticate(db, token))! };
};

type Step = string | ((seen: Json) => { tool: string; args: Json });
/** The real Bedrock library, with a stand-in for the network. "bodies" is exactly what would leave the server. */
function bedrock(steps: Step[]) {
  const bodies: string[] = [];
  const provider = createAmazonBedrock({ region: "ap-south-1", apiKey: "test", fetch: async (_url, init) => {
    const body = String(init!.body);
    const last = (JSON.parse(body).messages as Json[]).at(-1)!.content.at(-1);
    const step = steps[bodies.push(body) - 1]!;
    const seen = last.toolResult ? JSON.parse(last.toolResult.content[0].text) : {};
    const call = typeof step === "string" ? null : step(seen);
    return Response.json({
      output: { message: { role: "assistant", content: [call ? { toolUse: { toolUseId: `t${bodies.length}`, name: call.tool, input: call.args } } : { text: step }] } },
      stopReason: call ? "tool_use" : "end_turn", usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    });
  } });
  return { bodies, candidate: { provider: "bedrock", modelId: "global.amazon.nova-2-lite-v1:0", model: provider("global.amazon.nova-2-lite-v1:0"), inputPrice: 0.35, outputPrice: 2.95 } };
}
async function turn(account: Awaited<ReturnType<typeof person>>["account"], model: ReturnType<typeof bedrock>, text: string, conversationId?: string) {
  const events: TurnEvent[] = [];
  await runTurn({
    context: { db, account, simulatorSpeed: 1 }, conversationId, text, candidates: [model.candidate], caps: DEFAULT_CAPS, signal: new AbortController().signal,
    emit: (e) => events.push(e), onModelCall: () => {}, onError: (error) => { throw error; },
  });
  const started = events.find((e) => e.type === "conversation");
  return { id: started!.conversation_id, text: events.flatMap((e) => (e.type === "text" ? [e.text] : [])).join("\n"), tools: events.filter((e) => e.type === "tool" && e.status !== "running") as Json[] };
}

it("orders food without contact details or internal IDs in any request to the provider", async () => {
  const { token, account } = await person();
  const model = bedrock([
    () => ({ tool: "search_restaurants", args: { query: "paneer biryani" } }),
    (seen) => ({ tool: "add_to_cart", args: { dish_id: seen.restaurants[0].dishes[0].dish_id } }),
    "Paneer Biryani is in your cart.",
    () => ({ tool: "add_to_cart", args: { dish_id: "D0001", quantity: 2, mode: "set" } }),
    () => ({ tool: "preview_order", args: {} }),
    `Two Paneer Biryani from Spice Garden, total ₹400, to ${SAVED_ADDRESS}. Shall I place the order?`,
    // The ID comes from the instructions, as in the real flow.
    () => ({ tool: "place_order", args: { confirmation_id: /confirmation_id ([0-9a-f-]{36})/.exec(JSON.parse(model.bodies.at(-1)!).system[0].text)![1] } }),
    "Your order is placed.",
    () => ({ tool: "track_order", args: {} }),
    `It is on its way to ${SAVED_ADDRESS}.`,
  ]);
  const typed = "Paneer biryani to flat 7b, 12 lake road kothrud please. Call 98765 43210 or +91-9123456789, or write to ashalata@example.com";
  const first = await turn(account, model, typed);
  const second = await turn(account, model, "make it two and show me the order", first.id);
  const third = await turn(account, model, "yes", first.id);
  const fourth = await turn(account, model, "where is it?", first.id);

  // The person sees the real address, the order goes there, and it was placed only after the yes.
  expect(second.text).toContain(`to ${ADDRESS}, Pune. Shall I`);
  expect(fourth.text).toBe(`It is on its way to ${ADDRESS}, Pune.`);
  expect(third.tools).toMatchObject([{ name: "place_order", status: "succeeded", result: { total: 400, delivery_address: `${ADDRESS}, Pune` } }]);
  const [order] = (await db.select().from(schema.order)).filter((o) => o.userId === account.userId);
  expect(order).toMatchObject({ payablePaise: 40_000, deliveryAddress: `${ADDRESS}, Pune` });

  expect(model.bodies).toHaveLength(10);
  const sent = model.bodies.join("\n");
  const cart = (await db.select().from(schema.cart)).filter((c) => c.userId === account.userId).map((c) => c.id);
  expect(cart.length).toBeGreaterThan(0);
  // Only these two IDs may go out. They are random and could contain "7b" by chance, so they are taken out before the search.
  const { confirmation_id } = second.tools.find((t) => t.name === "preview_order")!.result;
  // Two constants in the tools' own description of what an ID looks like.
  const inFormatRule = ["00000000-0000-0000-0000-000000000000", "ffffffff-ffff-ffff-ffff-ffffffffffff"];
  expect(new Set(sent.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi))).toEqual(new Set([confirmation_id, order!.id, ...inFormatRule]));
  const rest = sent.replaceAll(confirmation_id, "").replaceAll(order!.id, "").toLowerCase();
  for (const secret of ["Lake", "lake road", "7B", "Kothrud", "98765", "43210", "9123456789", "ashalata", "Kulkarni", "@example", account.userId, first.id, token, ...cart, "cart_id", '"version', "_paise"]) {
    expect(rest, secret).not.toContain(secret.toLowerCase());
  }
  // What the work needs is still there.
  for (const needed of [confirmation_id, order!.id, "D0001", "Paneer Biryani", "Pune", "Allergens to avoid: peanut", SAVED_ADDRESS, "[phone removed]", "[email removed]"]) expect(sent).toContain(needed);
  // The person's own words are stored as they were.
  const [stored] = await loadMessages(db, first.id, 100);
  expect(stored!.message).toEqual({ role: "user", content: typed });
});

it("also cleans conversations from before the filter, with an address that has changed since", async () => {
  const { account } = await person();
  const id = (await openConversation(db, account.userId))!;
  const preview = { cart_id: "c0ffee00-0000-4000-8000-000000000001", version: 3, total: 200, total_paise: 20_000, items: [], confirmation_id: "91234567-1111-4222-8333-912345678901", delivery_address: `${OLD_ADDRESS}, Pune`, courier_note: "ring twice" };
  const old = [
    { role: "user", content: `My number is ९८७६५४३२१० and I live at ${OLD_ADDRESS}` },
    { role: "assistant", content: [{ type: "text", text: "I will call 9876543210." }, { type: "tool-call", toolCallId: "a", toolName: "preview_order", input: { note: "for ashalata@example.com" }, providerOptions: { x: { y: "hidden extra" } } }] },
    { role: "tool", content: [{ type: "tool-result", toolCallId: "a", toolName: "preview_order", output: { type: "json", value: preview } }] },
    { role: "assistant", content: `Total: ₹200. To: ${OLD_ADDRESS}, Pune, about 40 minutes. (confirmation_id: 91234567-1111-4222-8333-912345678901)` },
  ];
  await saveMessages(db, { conversationId: id, turnId: "0b9e4a53-6f0a-4a51-9d0c-2f3f0d6c1a11", position: 0, messages: old });
  const model = bedrock(["Hello again."]);
  await turn(account, model, "are you there?", id);
  const sent = model.bodies[0]!;
  for (const secret of ["Hill View", "Baner", "९८७६", "9876543210", "ashalata", "c0ffee00", "version", "_paise", "ring twice", "hidden extra"]) expect(sent, secret).not.toContain(secret);
  expect(sent.match(/91234567-1111-4222-8333-912345678901/g)).toHaveLength(2);
  expect(sent).toContain("Total: ₹200");
});

it("tells the person where the food goes when the model leaves it out", async () => {
  const { account } = await person();
  const steps: Step[] = [() => ({ tool: "add_to_cart", args: { dish_id: "D0004" } }), () => ({ tool: "preview_order", args: {} }), "Jain Dal, total ₹100. Shall I order?"];
  const { text, id } = await turn(account, bedrock(steps), "order the dal");
  expect(text).toBe(`Jain Dal, total ₹100. Shall I order?\n\nDelivery to: ${ADDRESS}, Pune.`);
  const saved = await loadMessages(db, id, 100);
  expect((saved.at(-1)!.message as Json).content).toBe(`Jain Dal, total ₹100. Shall I order?\n\nDelivery to: ${SAVED_ADDRESS}.`);
});

it("recognises contact details and leaves food, amounts and IDs alone", () => {
  const mask = maskFor({ address: "12 Lake Road, Kothrud", city: "Pune" });
  const hidden: [string, string][] = [
    ["9876543210", "[phone removed]"], ["+91 98765-43210.", "[phone removed]."], ["(+91) 98765 43210", "([phone removed]"], ["098765 43210", "[phone removed]"], ["020-2543 1234", "[phone removed]"], ["+44 20 7946 0958", "[phone removed]"],
    ["९८७६५ ४३२१०", "[phone removed]"], ["a.b+c@mail.example.co.in!", "[email removed]!"], ["asha@okbank", "[email removed]"], ["asha at example dot com", "[email removed]"],
    ["12, LAKE ROAD - Kothrud", SAVED_ADDRESS], ["near 12 Lake Road", `near ${SAVED_ADDRESS}`],
  ];
  for (const [text, expected] of hidden) {
    // The opening bracket belongs to the number, so it may or may not stay. The digits never do.
    if (text.startsWith("(")) expect(mask(text)).not.toMatch(/\d/);
    else expect(mask(text)).toBe(expected);
  }
  for (const text of ["2 paneer biryani under 300 at 8 30 pm", "Rs 2,100 for 10 people", "between 600 700 or 1500 rupees", "₹9876543210", "R001 and D0001", "98765432-1111-4222-8333-987654321012", "Lake View Restaurant, 12 dishes", "2026-12-25T15:11:02.169Z", "meet at the dot"]) {
    expect(mask(text)).toBe(text);
  }
  // An address that is only the city must not remove the city.
  expect(maskFor({ address: "Pune", city: "Pune" })("food in Pune")).toBe("food in Pune");
});

it("sends only tool fields that were chosen on purpose", () => {
  const withheld = new Set(["cart_id", "version"]);
  const compare = (schema: Json, allowed: Json | true, path: string) => {
    let type = schema;
    while (type.def.innerType ?? type.def.element) type = type.def.innerType ?? type.def.element;
    if (!type.shape) return expect(allowed, path).toBe(true);
    const expected = Object.keys(type.shape).filter((key) => !withheld.has(key) && !key.endsWith("_paise"));
    expect(Object.keys(allowed), path).toEqual(expect.arrayContaining(expected));
    for (const key of expected) compare(type.shape[key], (allowed as Json)[key], `${path}.${key}`);
  };
  expect(Object.keys(TOOL_FIELDS).sort()).toEqual(Object.keys(operations).sort());
  for (const [name, operation] of Object.entries(operations)) compare(operation.output as z.ZodType as unknown as Json, TOOL_FIELDS[name]!, name);
  for (const fields of Object.values(TOOL_FIELDS)) expect(JSON.stringify(fields)).not.toMatch(/paise|cart_id|version|email|phone|user/);
});

it("does not change the originals, and sends nothing of a tool or part it does not know", () => {
  const messages = [
    { role: "assistant", content: [{ type: "reasoning", text: "private thought" }, { type: "tool-call", toolCallId: "a", toolName: "constructor", input: {} }] },
    { role: "tool", content: [{ type: "tool-result", toolCallId: "a", toolName: "constructor", output: { type: "json", value: { password: "x" } } }, { type: "tool-result", toolCallId: "b", toolName: "add_to_cart", output: { type: "error-json", value: { error: { code: "unsafe_dish", message: "No.", internal: "row 5", rule: "allergen", allergens: ["peanut"] } } } }] },
  ] as unknown as ModelMessage[];
  const before = structuredClone(messages);
  const sent = JSON.stringify(outbound({ address: null, city: "Pune" }, { instructions: "Write to help@example.com", messages }));
  expect(messages).toEqual(before);
  for (const secret of ["private thought", "password", "row 5", "help@"]) expect(sent).not.toContain(secret);
  expect(sent).toContain('"error":{"code":"unsafe_dish","message":"No.","rule":"allergen","allergens":["peanut"]}');
});

it("names an address to the person only when it is certain which one is meant", () => {
  const text = `To ${SAVED_ADDRESS}`;
  expect(forPerson(text, ["1 $& Road", "1 $& Road"])).toBe("To 1 $& Road");
  for (const addresses of [[], ["1 A Road", "2 B Road"]]) expect(forPerson(text, addresses)).toBe("To your saved address");
});
