import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiError, errorBody, toApiError } from "../errors.ts";
import { logFailure } from "../mcp.ts";
import type { Context } from "../operations.ts";
import type { Candidate } from "./models.ts";
import type { SpendingCaps } from "./model-step.ts";
import { momentFor, type WeatherFor } from "../moment.ts";
import { PROMPT_VERSION, runTurn } from "./turn.ts";

const chatInput = z.object({
  conversation_id: z.uuid().optional(),
  message: z.string().trim().min(1).max(1_000),
  /** Set when the person talks to Genie: the language they chose. */
  spoken: z.enum(["en-IN", "hi-IN", "te-IN"]).optional(),
});

/** For each account, and for each address without a valid token. */
const PER_MINUTE = { max: 20, timeWindow: "1 minute" };
/**
 * For each address, whoever is signed in. Everyone who uses the website arrives from the web server's one address, so
 * this only stops floods. We do not ask who is behind it: X-Forwarded-For can be invented (TD-49, TD-56).
 */
const ADDRESS_PER_MINUTE = { max: 600, timeWindow: "1 minute" };

/** One user message in, a stream of events out (server-sent events). */
export function registerChat(app: FastifyInstance, options: { contextFor: (authorization: string | undefined) => Promise<Context>; candidates: Candidate[]; caps: SpendingCaps; commit: string; weatherFor: WeatherFor }) {
  // The route's own limit counts addresses, before anyone is known. This one counts the account that the token
  // belongs to. The plugin's hook runs only once per request, so a second hook would be skipped without a word.
  const accounts = new WeakMap<FastifyRequest, string>();
  const countForAccount = app.createRateLimit({
    ...PER_MINUTE,
    keyGenerator: (request) => {
      const account = accounts.get(request);
      if (!account) throw new Error("the account must be known before its messages are counted");
      return account;
    },
  });

  const countForStranger = app.createRateLimit(PER_MINUTE);

  app.post("/api/chat", { config: { rateLimit: ADDRESS_PER_MINUTE } }, async (request, reply) => {
    let refusal: unknown;
    const context = await options.contextFor(request.headers.authorization).catch((error: unknown) => {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
      refusal = error;
      return null;
    });
    if (context) accounts.set(request, context.account.userId);
    const used = await (context ? countForAccount : countForStranger)(request);
    if (!used.isAllowed && used.isExceeded) {
      reply.headers({ "x-ratelimit-limit": used.max, "x-ratelimit-remaining": 0, "x-ratelimit-reset": used.ttlInSeconds, "retry-after": used.ttlInSeconds });
      // The error handler words this like every other 429.
      throw Object.assign(new Error("too many messages"), { statusCode: 429 });
    }
    if (!context) throw refusal;
    const input = chatInput.parse(request.body);
    // An idea is a bonus: without it, the chat works as before.
    const moment = await momentFor(context.db, context.account, options.weatherFor).catch((error: unknown) => { logFailure(request.log, error); return null; });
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
        context, moment, conversationId: input.conversation_id, text: input.message, spoken: input.spoken, candidates: options.candidates, caps: options.caps, signal: left.signal, emit: send,
        onModelCall: (call) => {
          const details = { ...call, promptVersion: PROMPT_VERSION, commit: options.commit };
          if (call.errorClass) request.log.warn(details, "model call failed");
          else request.log.info(details, "model call");
        },
        // The kinds of mistake only, never the words.
        onCorrected: (problems) => request.log.warn({ problems, promptVersion: PROMPT_VERSION, commit: options.commit }, "answer corrected"),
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
