// A slow answer on its way through the website. Uses the forwarding code and the settings of the installed Next.js.
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { createEvaluator } from "@twiggy/db";
import { createTestDb } from "@twiggy/db/testing";
import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { expect, it, vi } from "vitest";
import { buildApp } from "./app.ts";

type Forward = (req: IncomingMessage, res: ServerResponse, url: object, upgradeHead: undefined, body: undefined, timeout: number | undefined) => Promise<unknown>;
const { proxyRequest } = createRequire(new URL("../../web/package.json", import.meta.url))("next/dist/server/lib/router-utils/proxy-request") as { proxyRequest: Forward };
const settings: string = "../../web/next.config.ts";

it("delivers an answer after more than 30 silent seconds, which Next.js cuts off by default", async () => {
  const { default: config } = await import(settings) as { default: { experimental?: { proxyTimeout?: number } } };
  expect(config.experimental?.proxyTimeout).toBe(120_000);
  // Next.js reports the connection it gives up on.
  const reported = vi.spyOn(console, "error").mockImplementation(() => {});

  const test = await createTestDb();
  // The provider fails after 16 seconds and answers the second try after another 16.
  const calls = new Map<string, number>();
  const model = new MockLanguageModelV4({ doGenerate: async ({ prompt }) => {
    const who = JSON.stringify(prompt.at(-1));
    const call = (calls.get(who) ?? 0) + 1;
    calls.set(who, call);
    await new Promise((resolve) => setTimeout(resolve, 16_000));
    if (call === 1) throw new APICallError({ message: "busy", url: "https://model.example", requestBodyValues: {}, statusCode: 503 });
    return {
      content: [{ type: "text", text: "Sorry for the wait." }], finishReason: { unified: "stop", raw: undefined }, warnings: [],
      usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
    };
  } });
  const app = buildApp({ db: test.db, candidates: [{ provider: "slow", modelId: "slow", model, inputPrice: 0, outputPrice: 0 }] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const api = (app.server.address() as AddressInfo).port;

  const ask = async (timeout: number | undefined) => {
    const web = createServer((req, res) => void proxyRequest(req, res, { protocol: "http:", hostname: "127.0.0.1", port: api, pathname: req.url, query: {} }, undefined, undefined, timeout).catch(() => {}));
    web.listen(0, "127.0.0.1");
    await once(web, "listening");
    const token = await createEvaluator(test.db, { diet: "veg", allergens: [], city: "Pune", budgetPaise: null });
    const started = performance.now();
    const text = await fetch(`http://127.0.0.1:${(web.address() as AddressInfo).port}/api/chat`, {
      method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ message: `hello ${timeout}` }),
    }).then((response) => response.text()).catch(() => "cut off");
    web.close();
    return { text, seconds: (performance.now() - started) / 1_000 };
  };
  const [ours, byDefault] = await Promise.all([ask(config.experimental?.proxyTimeout), ask(undefined)]);
  expect(ours.text).toContain("Sorry for the wait.");
  expect(ours.text).toContain('{"type":"done"}');
  expect(ours.seconds).toBeGreaterThan(31);
  expect(byDefault.text).not.toContain("Sorry for the wait.");
  expect(byDefault.seconds).toBeLessThan(32);

  reported.mockRestore();
  await app.close();
  await test.close();
}, 60_000);
