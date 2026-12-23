import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { errorBody, toApiError } from "../errors.ts";
import { logFailure } from "../mcp.ts";
import type { Context } from "../operations.ts";
import type { Candidate } from "./models.ts";
import type { SpendingCaps } from "./step.ts";
import { runTurn } from "./turn.ts";

const chatInput = z.object({ conversation_id: z.uuid().optional(), message: z.string().trim().min(1).max(1_000) });

/** One user message in, a stream of events out (server-sent events). */
export function registerChat(app: FastifyInstance, options: { contextFor: (authorization: string | undefined) => Promise<Context>; candidates: Candidate[]; caps: SpendingCaps }) {
  app.post("/api/chat", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const context = await options.contextFor(request.headers.authorization);
    const input = chatInput.parse(request.body);
    const left = new AbortController();
    reply.raw.on("close", () => left.abort());
    const send = (event: object) => {
      if (!reply.raw.headersSent) {
        reply.hijack();
        reply.raw.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" });
      }
      if (!reply.raw.destroyed) reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    try {
      await runTurn({
        context, conversationId: input.conversation_id, text: input.message, candidates: options.candidates, caps: options.caps, signal: left.signal, emit: send,
        onProblem: (provider, errorClass) => request.log.warn({ provider, errorClass }, "model call failed"),
        onError: (error) => logFailure(request.log, error),
      });
    } catch (error) {
      // Before the first event, the normal error handler can still answer.
      if (!reply.raw.headersSent) throw error;
      logFailure(request.log, error);
      send({ type: "error", ...errorBody(toApiError(error)) });
    }
    reply.raw.end();
  });
}
