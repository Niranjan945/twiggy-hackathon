// Voice with a stand-in for Sarvam: what our code allows, not how well it hears.
import { schema, type Db } from "@twiggy/db";
import { createTestDb } from "@twiggy/db/testing";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildApp } from "../app.ts";
import { DEFAULT_CAPS, type SpendingCaps } from "../agent/model-step.ts";
import { forSpeaker } from "./route.ts";
import { HEARING_COST, sarvam, speakingCost, speechFromEnv } from "./sarvam.ts";

let test: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => { test = await createTestDb(); db = test.db; });
afterAll(() => test.close());

type Sent = { url: string; init: RequestInit };
const answer = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
async function start(reply: () => Promise<Response>, caps: SpendingCaps = DEFAULT_CAPS) {
  const sent: Sent[] = [];
  const lines: string[] = [];
  const models = { hearModel: "saaras:v4", speakModel: "bulbul:v4-flash" };
  const speech = { ...models, ...sarvam({ key: "secret-key", ...models, fetch: (async (url: string, init: RequestInit) => { sent.push({ url, init }); return reply(); }) as typeof fetch }) };
  const app = buildApp({ db, caps, speech, tokensPerMinute: 1_000, logger: { stream: { write: (line) => lines.push(line) } } });
  const token = (await app.inject({ method: "POST", url: "/api/eval/token", payload: { diet: "veg", allergens: [], city: "Pune", budget: 500 } })).json().token as string;
  const post = (path: string, payload: Buffer | object, type = "application/json", as: string | null = token) =>
    app.inject({ method: "POST", url: `/api/voice/${path}`, payload, headers: { "content-type": type, ...(as && { authorization: `Bearer ${as}` }) } });
  return { app, sent, lines, post, hear: (audio = Buffer.from("sound"), type = "audio/webm;codecs=opus", as?: string | null) => post("hear", audio, type, as) };
}
const usage = async () => (await db.select().from(schema.providerUsage)).at(-1)!;

it("turns a recording into text, and only that", async () => {
  const { hear, post, sent, lines, app } = await start(answer(200, { transcript: " yes, order it ", language_code: "en-IN" }));
  const heard = await hear();
  expect([heard.statusCode, heard.json()]).toEqual([200, { text: "yes, order it", language: "en-IN" }]);
  const form = sent[0]!.init.body as FormData;
  expect(sent[0]!.url).toBe("https://api.sarvam.ai/speech-to-text");
  expect([form.get("model"), form.get("mode"), form.get("language_code"), (form.get("file") as File).type]).toEqual(["saaras:v4", "transcribe", "unknown", "audio/webm"]);
  expect(await usage()).toMatchObject({ provider: "sarvam", model: "saaras:v4", costMicroUsd: HEARING_COST, errorClass: null });
  await post("hear?language=te-IN", Buffer.from("sound"), "audio/webm");
  expect((sent[1]!.init.body as FormData).get("language_code")).toBe("te-IN");
  // A spoken yes approves nothing: no message was sent and no confirmation exists.
  expect(await db.select().from(schema.chatMessage)).toEqual([]);
  expect(await db.select().from(schema.confirmation)).toEqual([]);
  for (const secret of ["order it", "secret-key"]) expect(lines.join("")).not.toContain(secret);
  await app.close();
});

it("reads an answer aloud, without marks or contact details", async () => {
  const { post, sent, app } = await start(answer(200, { audios: [Buffer.from("mp3").toString("base64")] }));
  const spoken = await post("speak", { text: "**Pav Bhaji** is ₹114.\nWrite to asha@example.com", language: "hi-IN" });
  expect([spoken.statusCode, spoken.headers["content-type"], spoken.body]).toEqual([200, "audio/mpeg", "mp3"]);
  const body = JSON.parse(sent[0]!.init.body as string);
  expect(body).toEqual({ text: "Pav Bhaji is 114 rupees. Write to [email removed]", language_code: "hi-IN", model: "bulbul:v4-flash", speaker: "aparna_hi_customer", output_audio_codec: "mp3" });
  expect(await usage()).toMatchObject({ characters: body.text.length, costMicroUsd: speakingCost(body.text.length) });
  await app.close();
});

it("stops at a sentence when an answer is long", () => {
  const text = forSpeaker("This is one sentence of the answer. ".repeat(20));
  expect(text.length).toBeLessThanOrEqual(400);
  expect(text).toMatch(/answer\.$/);
  // The total and the question are always read. The address is on the screen.
  const order = `I added Paneer Butter Masala and three more dishes. ${"They are all rated very well by other people. ".repeat(5)}The total is ₹409. To order, please say: yes, place the order.`;
  const heard = forSpeaker(`${order}\n\nDelivery to: 12 Lake Road, Bengaluru.`);
  expect(heard).toMatch(/^I added Paneer.* The total is 409 rupees\. To order, please say: yes, place the order\.$/);
  expect(heard.length).toBeLessThanOrEqual(200);
  expect(forSpeaker("My picks:\n- Pav Bhaji, ₹114\nWhich one?")).toBe("My picks: Pav Bhaji, 114 rupees. Which one?");
});

it.each([[402, 503, "voice_no_credit"], [429, 503, "voice_busy"], [403, 503, "voice_auth"], [400, 422, "voice_not_understood"], [500, 503, "voice_unavailable"]])("says what to do when Sarvam answers %i", async (theirs, ours, code) => {
  const { hear, sent, app } = await start(answer(theirs, { error: { message: "provider detail" } }));
  const res = await hear();
  expect([res.statusCode, res.json().error.code]).toEqual([ours, code]);
  expect(res.json().error.message).toMatch(/type your message/);
  expect(res.body).not.toContain("provider detail");
  // One paid try at most.
  expect(sent).toHaveLength(1);
  await app.close();
});

it("refuses strangers, silence, other files, large recordings and floods before paying", async () => {
  const { hear, post, sent, app } = await start(answer(200, { transcript: "", language_code: null }));
  expect((await hear(undefined, undefined, null)).statusCode).toBe(401);
  expect((await hear(Buffer.alloc(0))).statusCode).toBe(400);
  expect((await hear(Buffer.from("x"), "video/mp4")).statusCode).toBe(415);
  expect((await hear(Buffer.alloc(1024 * 1024 + 1))).statusCode).toBe(413);
  expect((await post("speak", { text: "" })).statusCode).toBe(400);
  expect(sent).toHaveLength(0);
  expect((await hear()).json().error.code).toBe("nothing_heard");
  const codes = await Promise.all(Array.from({ length: 32 }, () => hear().then((r) => r.statusCode)));
  expect(codes).toContain(429);
  await app.close();
});

it("stops at the spending cap", async () => {
  const { hear, sent, app } = await start(answer(200, {}), { ...DEFAULT_CAPS, userToday: 0 });
  expect((await hear()).json().error.code).toBe("usage_limit");
  expect(sent).toHaveLength(0);
  await app.close();
});

it("tells the website whether there is a microphone to show", async () => {
  const { app } = await start(vi.fn());
  expect((await app.inject("/api/voice")).json()).toEqual({ available: true });
  const without = buildApp({ db });
  expect((await without.inject("/api/voice")).json()).toEqual({ available: false });
  expect((await without.inject({ method: "POST", url: "/api/voice/hear" })).statusCode).toBe(404);
  expect(speechFromEnv({})).toBeUndefined();
  expect(speechFromEnv({ SARVAM_API_KEY: "k" })).toMatchObject({ hearModel: "saaras:v4", speakModel: "bulbul:v4-flash" });
  await Promise.all([app.close(), without.close()]);
});
