// Checks a running API from outside, for example right after deploying. Uses no AI model, so it costs nothing there.
//   pnpm smoke https://api.example.com
// It creates three test accounts and one order, which it cancels. They stay in that server's database for good.
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { operations } from "../src/operations.ts";

type Json = Record<string, any>;
const base = process.argv.slice(2).find((a) => a !== "--")?.replace(/\/$/, "");
if (!base || !URL.canParse(base)) throw new Error("Give the address of the API, such as https://api.example.com");

let failed = 0;
function check(name: string, passed: boolean, seen?: unknown) {
  if (!passed) failed++;
  console.log(`${passed ? "PASS" : "FAIL"} ${name}${passed ? "" : `: ${JSON.stringify(seen)?.slice(0, 300)}`}`);
}
async function rest(method: "GET" | "POST", path: string, token?: string, body?: object) {
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(20_000), headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { "content-type": "application/json" }) }, ...(body && { body: JSON.stringify(body) }),
  });
  return { status: response.status, json: await response.json().catch(() => ({})) as Json };
}
async function connect(token: string) {
  const client = new Client({ name: "smoke", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  const use = async (name: string, args: Json = {}) => {
    const result = await client.callTool({ name, arguments: args }) as Json;
    return JSON.parse(result.content[0].text) as Json;
  };
  return { client, use };
}

for (const path of ["/health", "/ready"]) { const r = await rest("GET", path); check(`${path} answers`, r.status === 200, r); }
check("the API refuses a request without a token", (await rest("GET", "/api/cart")).status === 401);
const anonymous = await rest("POST", "/mcp", undefined, { jsonrpc: "2.0", id: 1, method: "tools/list" });
check("/mcp refuses a request without a token", anonymous.status === 401, anonymous);

const profile = { diet: "nonveg", allergens: ["dairy"], city: "Pune" };
const [a, b] = await Promise.all([1, 2].map(() => rest("POST", "/api/eval/token", undefined, profile)));
if (!a?.json.token || !b?.json.token) throw new Error(`No test token: ${a?.status} ${JSON.stringify(a?.json)}`);
const [me, other] = [await connect(a.json.token), await connect(b.json.token)];

const names = (await me.client.listTools()).tools.map((t) => t.name).sort();
check("/mcp offers exactly the eight tools", names.join() === Object.keys(operations).sort().join(), names);

const found = await me.use("search_restaurants", { query: "no dairy", limit: 10 });
const dishes = (found.restaurants ?? []).flatMap((r: Json) => r.dishes) as Json[];
check("search finds dishes, none with the saved allergen", dishes.length > 0 && dishes.every((d) => !d.listed_allergens.includes("dairy")), found);
check("search refuses an allergen that is not saved", (await me.use("search_restaurants", { query: "no soy" })).error?.code === "allergen_not_saved");
// Someone without the allergy sees which dishes list dairy.
const free = await connect((await rest("POST", "/api/eval/token", undefined, { ...profile, allergens: [] })).json.token);
const dairy = ((await free.use("search_restaurants", { query: "lassi paneer", limit: 10 })).restaurants ?? []).flatMap((r: Json) => r.dishes).find((d: Json) => d.listed_allergens.includes("dairy")) as Json | undefined;
const refused = dairy ? await me.use("add_to_cart", { dish_id: dairy.dish_id }) : { error: { code: "no dish with dairy found" } };
check("the cart refuses a dish with the saved allergen", refused.error?.code === "unsafe_dish", refused);

const cart = await me.use("add_to_cart", { dish_id: dishes[0]?.dish_id });
check("a dish can be added, without fees", cart.total === dishes[0]?.price && cart.fees === 0, cart);
check("another account does not see this cart", (await other.use("view_cart")).items?.length === 0);
const stale = await me.use("preview_order");
check("preview returns a confirmation ID", typeof stale.confirmation_id === "string", stale);
const early = await rest("POST", "/api/orders", a.json.token, { confirmation_id: stale.confirmation_id });
check("no order without an approval", early.json.error?.code === "not_approved", early);
await me.use("add_to_cart", { dish_id: dishes[0]?.dish_id, quantity: 2, mode: "set" });
const old = await me.use("place_order", { confirmation_id: stale.confirmation_id });
check("a preview from before a cart change is refused", old.error?.code === "cart_changed", old);
const preview = await me.use("preview_order");
const stolen = await other.use("place_order", { confirmation_id: preview.confirmation_id });
check("another account cannot use the confirmation ID", stolen.error?.code === "confirmation_not_found", stolen);
const placed = await Promise.all([1, 2, 3].map(() => me.use("place_order", { confirmation_id: preview.confirmation_id })));
check("three calls at once place one order", placed[0]!.order_id !== undefined && new Set(placed.map((p) => p.order_id)).size === 1, placed);
const { order_id } = placed[0]!;
check("the order equals the preview", placed[0]!.total === preview.total, placed[0]);
check("the order can be tracked", (await me.use("track_order", { order_id })).order_id === order_id);
check("another account cannot see the order", (await other.use("track_order", { order_id })).error?.code === "order_not_found");
check("the order can be cancelled", (await me.use("cancel_order", { order_id })).status === "CANCELLED");

await Promise.all([me, other, free].map((c) => c.client.close()));
console.log(failed === 0 ? "All checks passed." : `${failed} checks failed.`);
process.exitCode = failed === 0 ? 0 : 1;
