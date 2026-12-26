// Measures how fast a running API answers, from this computer. Uses no AI model and places no order.
//   pnpm speed https://api.example.com
// It creates one test account and three previews. They stay in that server's database.
type Json = Record<string, any>;
const base = process.argv.slice(2).find((a) => a !== "--")?.replace(/\/$/, "");
if (!base || !URL.canParse(base)) throw new Error("Give the address of the API, such as https://api.example.com");

let token = "";
async function call(method: "GET" | "POST", path: string, body?: object) {
  const start = performance.now();
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(20_000), headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { "content-type": "application/json" }) }, ...(body && { body: JSON.stringify(body) }),
  });
  const json = await response.json().catch(() => ({})) as Json;
  return { ms: performance.now() - start, ok: response.ok, json };
}
const at = (sorted: number[], share: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)]!);

/** Runs a call `times` times, `together` at once. */
async function measure(name: string, times: number, together: number, run: () => ReturnType<typeof call>) {
  const results: Awaited<ReturnType<typeof call>>[] = [];
  for (let done = 0; done < times; done += together) results.push(...await Promise.all(Array.from({ length: together }, run)));
  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  console.log(`${name.padEnd(34)} median ${at(ms, 0.5)} ms, p95 ${at(ms, 0.95)} ms, slowest ${at(ms, 1)} ms, ${results.filter((r) => !r.ok).length} of ${times} failed`);
}

const first = await call("POST", "/api/eval/token", { diet: "veg", allergens: ["peanut"], city: "Pune" });
if (!first.json.token) throw new Error("No test token");
token = first.json.token;
console.log(`First call, new test account: ${Math.round(first.ms)} ms`);

const search = await call("GET", "/api/restaurants?query=paneer");
const restaurant = search.json.restaurants[0];
const dish = restaurant.dishes[0].dish_id;
await measure("Health (no database)", 20, 1, () => call("GET", "/health"));
await measure("Search", 20, 1, () => call("GET", "/api/restaurants?query=paneer"));
await measure("Menu", 20, 1, () => call("GET", `/api/restaurants/${restaurant.restaurant_id}/menu`));
await measure("Add to cart", 10, 1, () => call("POST", "/api/cart/items", { dish_id: dish, quantity: 1 }));
await measure("View cart", 20, 1, () => call("GET", "/api/cart"));
await measure("Preview", 3, 1, () => call("POST", "/api/orders/preview", {}));
await measure("Search, 10 people at once", 50, 10, () => call("GET", "/api/restaurants?query=paneer"));
await measure("View cart, 25 at once", 50, 25, () => call("GET", "/api/cart"));
