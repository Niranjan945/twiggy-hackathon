import { trackOrder } from "@twiggy/db";
import type { FastifyInstance } from "fastify";
import { errorBody, toApiError } from "./errors.ts";
import { toOutput } from "./format-result.ts";
import { logFailure } from "./mcp.ts";
import type { Context } from "./operations.ts";

/** How often the order is read, and how long one connection stays open. The page then connects again. */
export type Pace = { everyMs: number; forMs: number };
export const LIVE_PACE: Pace = { everyMs: 5_000, forMs: 100_000 };

/**
 * The latest order, sent at once and again whenever its status changes (server-sent events, TD-66).
 * Ends when nothing can change any more, when the person leaves, or after `forMs`.
 */
export function registerLiveOrder(app: FastifyInstance, options: { contextFor: (authorization: string | undefined) => Promise<Context>; pace: Pace }) {
  app.get("/api/orders/latest/live", async (request, reply) => {
    const { db, account, simulatorSpeed } = await options.contextFor(request.headers.authorization);
    // Before the first event, a normal error can still be sent: no order yet, or no database.
    let order = await trackOrder(db, account, undefined, simulatorSpeed);
    let left = false;
    let wake = () => {};
    reply.raw.on("close", () => { left = true; wake(); });
    reply.hijack();
    reply.raw.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" });
    const send = (event: object) => { if (!reply.raw.destroyed) reply.raw.write(`data: ${JSON.stringify(event)}\n\n`); };
    send({ type: "order", order: toOutput(order) });
    const until = Date.now() + options.pace.forMs;
    try {
      while (!left && order.status !== "DELIVERED" && order.status !== "CANCELLED" && Date.now() < until) {
        await new Promise<void>((resolve) => { const timer = setTimeout(resolve, options.pace.everyMs); wake = () => { clearTimeout(timer); resolve(); }; });
        if (left) break;
        const next = await trackOrder(db, account, undefined, simulatorSpeed);
        if (next.orderId !== order.orderId || next.status !== order.status) send({ type: "order", order: toOutput(next) });
        // Keeps the connection through the website open while nothing happens.
        else reply.raw.write(": waiting\n\n");
        order = next;
      }
    } catch (error) {
      const known = toApiError(error);
      if (known.status >= 500) logFailure(request.log, error);
      send({ type: "error", ...errorBody(known) });
    }
    reply.raw.end();
  });
}
