// Live tracking, the usual dish, and ideas for the hour and the weather.
import type { AddressInfo } from "node:net";
import { createEvaluator, schema, type Db } from "@twiggy/db";
import { createTestDb } from "@twiggy/db/testing";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildApp } from "./app.ts";
import { ideasFor, momentFor, openMeteo } from "./moment.ts";

type Json = Record<string, any>;
let test: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => { test = await createTestDb(); db = test.db; });
afterAll(() => test.close());

const newUser = (over = {}) => createEvaluator(db, { diet: "veg", allergens: [], city: "Pune", budgetPaise: null, ...over });
const start = (over = {}) => {
  const app = buildApp({ db, tokensPerMinute: 1_000, ...over });
  const call = async (method: "GET" | "POST", url: string, token: string, payload?: Json) => {
    const res = await app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });
    return { status: res.statusCode, body: res.json() as Json };
  };
  const order = async (token: string, dish_id = "D0001") => {
    await call("POST", "/api/cart/items", token, { dish_id });
    const { confirmation_id } = (await call("POST", "/api/orders/preview", token, {})).body;
    await call("POST", `/api/confirmations/${confirmation_id}/approve`, token, {});
    return (await call("POST", "/api/orders", token, { confirmation_id })).body.order_id as string;
  };
  return { app, call, order };
};

it("pushes every status of an order, once each, and then ends", async () => {
  // One second is four minutes. A busy computer may open the stream late, but must not miss a step after that.
  const { app, order } = start({ simulatorSpeed: 240, livePace: { everyMs: 20, forMs: 20_000 } });
  const token = await newUser();
  await order(token);
  await app.listen({ host: "127.0.0.1", port: 0 });
  const response = await fetch(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/orders/latest/live`, { headers: { authorization: `Bearer ${token}` } });
  expect(response.headers.get("content-type")).toBe("text/event-stream");
  const seen = (await response.text()).split("\n\n").filter((e) => e.startsWith("data: ")).map((e) => JSON.parse(e.slice(6)).order.status as string);
  expect(new Set(seen).size).toBe(seen.length);
  expect(seen).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"].slice(-seen.length));
  expect(seen.length).toBeGreaterThanOrEqual(2);
  await app.close();
}, 30_000);

it("tells about a cancelled order, stops after a while, and shows nobody else's order", async () => {
  const { app, call, order } = start({ livePace: { everyMs: 20, forMs: 150 } });
  const token = await newUser();
  const live = async (who?: string) => app.inject({ url: "/api/orders/latest/live", headers: who ? { authorization: `Bearer ${who}` } : {} });
  expect((await live()).statusCode).toBe(401);
  expect((await live(token)).json().error.code).toBe("order_not_found");
  const id = await order(token);
  const quiet = await live(token);
  expect([quiet.body.match(/data: /g)!.length, quiet.body.includes(": waiting")]).toEqual([1, true]);
  expect((await live(await newUser())).statusCode).toBe(404);
  await call("POST", `/api/orders/${id}/cancel`, token, {});
  expect((await live(token)).body).toContain('"status":"CANCELLED"');
  await app.close();
});

it("remembers what someone orders most, and never against their rules", async () => {
  const { app, call, order } = start();
  const token = await newUser({ diet: "nonveg" });
  const usual = async () => (await call("GET", "/api/suggestions", token)).body.usual;
  expect(await usual()).toBeNull();
  await order(token, "D0002");
  expect(await usual()).toBeNull();
  await order(token, "D0002");
  await order(token, "D0001");
  expect(await usual()).toMatchObject({ dish_id: "D0002", name: "Chicken Biryani", restaurant: "Spice Garden", times_ordered: 2, price: 250 });
  // A cancelled order is no habit.
  for (let i = 0; i < 3; i++) await call("POST", `/api/orders/${await order(token, "D0003")}/cancel`, token, {});
  expect(await usual()).toMatchObject({ dish_id: "D0002" });
  // Someone who turns vegetarian is not offered chicken.
  await test.sql("update profile set diet = 'veg'");
  expect(await usual()).toBeNull();
  expect((await app.inject({ url: "/api/suggestions" })).statusCode).toBe(401);
  await app.close();
});

it("fits ideas to the hour in India and to the weather, from cuisines that can be ordered", async () => {
  const all = ["Biryani", "Chinese", "Desserts", "Healthy", "North Indian", "South Indian", "Street Food"];
  const dinner = { from: 19, name: "dinner time", cuisines: ["North Indian", "Biryani"], line: "Dinner time" };
  expect(ideasFor(dinner, "Mumbai", { temperature: 27, rain: true }, all)).toEqual([{ reason: "It’s raining in Mumbai", cuisine: "Street Food" }, { reason: "Dinner time", cuisine: "North Indian" }]);
  expect(ideasFor(dinner, "Delhi", { temperature: 41, rain: false }, all)[0]).toMatchObject({ cuisine: "Healthy" });
  // The cool-weather idea takes Biryani, so dinner takes the other one.
  expect(ideasFor(dinner, "Delhi", { temperature: 9, rain: false }, all).map((i) => i.cuisine)).toEqual(["Biryani", "North Indian"]);
  expect(ideasFor(dinner, "Pune", { temperature: 25, rain: false }, all)).toHaveLength(1);
  expect(ideasFor(dinner, "Pune", null, [])).toEqual([]);

  const account = { userId: "nobody", accountKind: "evaluator" as const, pricingMode: "evaluator" as const, diet: "veg" as const, allergens: [], city: "Pune", address: null, lat: null, lng: null, defaultBudgetPaise: null };
  const at = async (utc: string) => (await momentFor(db, account, async () => null, new Date(utc))).partOfDay;
  // 02:00 UTC is 07:30 in India.
  expect([await at("2026-12-26T02:00:00Z"), await at("2026-12-26T07:00:00Z"), await at("2026-12-26T12:00:00Z"), await at("2026-12-26T15:00:00Z"), await at("2026-12-26T20:00:00Z")])
    .toEqual(["breakfast time", "lunch time", "evening snack time", "dinner time", "late night"]);
});

it("asks the weather service rarely, sends it only a city centre, and works without it", async () => {
  let clock = 0;
  const answer = (current: object | null, status = 200) => async () => new Response(JSON.stringify({ current }), { status });
  const send = vi.fn(answer({ temperature_2m: 26.6, precipitation: 0, weather_code: 63 }));
  const weather = openMeteo(send as unknown as typeof fetch, () => clock);
  expect(await Promise.all([weather("Mumbai"), weather("Mumbai")])).toEqual([{ temperature: 27, rain: true }, { temperature: 27, rain: true }]);
  expect(send).toHaveBeenCalledTimes(1);
  expect((send.mock.calls as unknown as string[][])[0]![0]).toBe("https://api.open-meteo.com/v1/forecast?latitude=19.08&longitude=72.88&current=temperature_2m,precipitation,weather_code");
  clock += 21 * 60_000;
  send.mockImplementation(answer({ temperature_2m: 30, precipitation: 0, weather_code: 3 }));
  expect(await weather("Mumbai")).toEqual({ temperature: 30, rain: false });
  expect(await weather("Atlantis")).toBeNull();

  for (const broken of [answer(null), answer({}, 500), answer({ temperature_2m: "warm" }), async () => { throw new Error("offline"); }]) {
    const fails = vi.fn(broken);
    const none = openMeteo(fails as unknown as typeof fetch, () => clock);
    expect([await none("Pune"), await none("Pune")]).toEqual([null, null]);
    expect(fails).toHaveBeenCalledTimes(1);
  }
});
