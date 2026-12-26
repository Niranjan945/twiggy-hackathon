import { groupMenu, joinGroup, pickDish, readInvite, startGroup, takeOverGroup, viewGroup, type Db } from "@twiggy/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { toOutput } from "./format-result.ts";
import type { Context } from "./operations.ts";

const name = z.string().trim().min(1, "Please write your name").max(40);
const start = z.object({ restaurant_id: z.string().min(1).max(100), name });
const pick = z.object({ dish_id: z.string().min(1).max(100), quantity: z.int().min(0).max(50) });
const codeOf = (request: FastifyRequest) => z.string().regex(/^[\w-]{16}$/, "This is not a group link").parse((request.params as { code?: string }).code);

/** Group orders by shared link (TD-70). For the website only: assistants keep the eight tools of the contest. */
export function registerGroups(app: FastifyInstance, options: { db: Db; contextFor: (authorization: string | undefined) => Promise<Context> }) {
  const { db } = options;
  const accountOf = async (request: FastifyRequest) => (await options.contextFor(request.headers.authorization)).account;

  /** Public: a friend reads who invites them before saying who they are. The code cannot be guessed. */
  app.get("/api/groups/:code/invite", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, async (request) => toOutput(await readInvite(db, codeOf(request))));
  app.post("/api/groups", async (request) => {
    const account = await accountOf(request);
    const input = start.parse(request.body ?? {});
    return toOutput(await startGroup(db, account, { restaurantId: input.restaurant_id, name: input.name }));
  });
  app.get("/api/groups/:code", async (request) => toOutput(await viewGroup(db, await accountOf(request), codeOf(request))));
  app.get("/api/groups/:code/menu", async (request) => toOutput(await groupMenu(db, await accountOf(request), codeOf(request))));
  app.post("/api/groups/:code/join", async (request) => {
    const account = await accountOf(request);
    return toOutput(await joinGroup(db, account, codeOf(request), z.object({ name }).parse(request.body ?? {}).name));
  });
  app.post("/api/groups/:code/picks", async (request) => {
    const account = await accountOf(request);
    const input = pick.parse(request.body ?? {});
    return toOutput(await pickDish(db, account, codeOf(request), { dishId: input.dish_id, quantity: input.quantity }));
  });
  app.post("/api/groups/:code/checkout", async (request) => toOutput(await takeOverGroup(db, await accountOf(request), codeOf(request))));
}
