import { DIETS, parseAllergen, type Allergen } from "@twiggy/core/policy";
import { MAX_PAISE } from "@twiggy/core/pricing";
import { approveConfirmation, createEvaluator, findCity, listCities, openCuisines, type Db } from "@twiggy/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiError } from "./errors.ts";
import { operations, toPaise, type Context, type OperationName } from "./operations.ts";

const evaluatorInput = z.object({
  diet: z.enum(DIETS),
  allergens: z.array(z.string().max(40)).max(20).default([]),
  city: z.string().min(1).max(60),
  // 39 of the 40 sample profiles have no budget.
  budget: z.number().min(0.01).max(MAX_PAISE / 100).nullish(),
});

/** Query strings are text, so turn numbers back into numbers. The operation still validates them. */
const fromQuery = (query: unknown) => Object.fromEntries(Object.entries(query as Record<string, unknown>)
  .map(([key, value]) => [key, key !== "query" && typeof value === "string" && /^\d+(\.\d+)?$/.test(value) ? Number(value) : value]));
const params = (request: FastifyRequest) => request.params as Record<string, string>;
const body = (request: FastifyRequest) => (request.body ?? {}) as Record<string, unknown>;

export function registerRoutes(app: FastifyInstance, options: { db: Db; contextFor: (authorization: string | undefined) => Promise<Context>; tokensPerMinute: number }) {
  const { db, contextFor } = options;

  /** Competition contract. Public, so it is limited by address. */
  app.post("/api/eval/token", { config: { rateLimit: { max: options.tokensPerMinute, timeWindow: "1 minute" } } }, async (request) => {
    const input = evaluatorInput.parse(request.body);
    const allergens = new Set<Allergen>();
    for (const word of input.allergens) {
      const known = parseAllergen(word);
      // Ignoring it would be dangerous: the user would believe they are protected.
      if (!known) throw new ApiError(400, "unknown_allergen", `We cannot check for this allergen: ${word}`);
      for (const allergen of known) allergens.add(allergen);
    }
    const city = await findCity(db, input.city);
    if (!city) throw new ApiError(400, "unknown_city", "We have no restaurants in this city.", { cities: await listCities(db) });
    return { token: await createEvaluator(db, { diet: input.diet, allergens: [...allergens], city, budgetPaise: input.budget == null ? null : toPaise(input.budget) }) };
  });

  const serve = (method: "GET" | "POST", url: string, name: OperationName, input: (request: FastifyRequest) => unknown) =>
    app.route({ method, url, handler: async (request) => operations[name].run(await contextFor(request.headers.authorization), input(request)) });

  serve("GET", "/api/restaurants", "search_restaurants", (r) => fromQuery(r.query));
  serve("GET", "/api/restaurants/:id/menu", "get_menu", (r) => ({ restaurant_id: params(r).id }));
  serve("GET", "/api/cart", "view_cart", () => ({}));
  serve("POST", "/api/cart/items", "add_to_cart", body);
  serve("POST", "/api/orders/preview", "preview_order", body);
  serve("POST", "/api/orders", "place_order", body);
  serve("GET", "/api/orders/latest", "track_order", () => ({}));
  serve("GET", "/api/orders/:id", "track_order", (r) => ({ order_id: params(r).id }));
  serve("POST", "/api/orders/:id/cancel", "cancel_order", (r) => ({ order_id: params(r).id }));

  /** For the web page's cuisine buttons. Not a tool: an assistant can search instead. */
  app.get("/api/cuisines", async (request) => {
    const { account } = await contextFor(request.headers.authorization);
    return { cuisines: await openCuisines(db, account) };
  });

  /** The user's own click. Deliberately not a tool, so the chat agent cannot approve its own orders. */
  app.post("/api/confirmations/:id/approve", async (request) => {
    const { account } = await contextFor(request.headers.authorization);
    const { high_value_approved } = z.object({ high_value_approved: z.boolean().default(false) }).parse(body(request));
    const approved = await approveConfirmation(db, {
      userId: account.userId, confirmationId: z.uuid().parse(params(request).id), via: "web", highValue: high_value_approved,
    });
    if (!approved) throw new ApiError(409, "nothing_to_approve", "This preview has expired or was already used. Preview the order again.");
    return { approved: true };
  });
}
