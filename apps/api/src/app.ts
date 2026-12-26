import rateLimit from "@fastify/rate-limit";
import { authenticate, type Db } from "@twiggy/db";
import Fastify from "fastify";
import type { Candidate } from "./agent/models.ts";
import { registerChat } from "./agent/route.ts";
import { DEFAULT_CAPS, type SpendingCaps } from "./agent/model-step.ts";
import { registerAuth } from "./auth.ts";
import { ApiError, errorBody, toApiError } from "./errors.ts";
import { logFailure, registerMcp } from "./mcp.ts";
import type { Context } from "./operations.ts";
import { registerGroups } from "./groups.ts";
import { LIVE_PACE, registerLiveOrder, type Pace } from "./live-order.ts";
import type { WeatherFor } from "./moment.ts";
import { registerRoutes } from "./routes.ts";
import { registerVoice } from "./voice/route.ts";
import type { speechFromEnv } from "./voice/sarvam.ts";

type Options = {
  /** A stream receives the log lines instead of the console, for tests. */
  logger?: boolean | { stream: { write: (line: string) => void } };
  checkDatabase?: () => Promise<void>;
  /** Without a database, only the health routes exist. */
  db?: Db;
  allowedOrigins?: string[];
  /**
   * Addresses or ranges of the proxies in front of the server (checked in config.ts). X-Forwarded-For is believed
   * only from these. Without them, everyone behind the host's proxy shares one address, and so one rate limit.
   */
  trustedProxies?: string[];
  /** Above 1, orders move through their statuses faster than real time. */
  simulatorSpeed?: number;
  tokensPerMinute?: number;
  /** AI models for the chat, best first. Without any, the chat says it is unavailable and everything else works. */
  candidates?: Candidate[];
  caps?: SpendingCaps;
  /** Without it, the website shows no microphone. */
  speech?: ReturnType<typeof speechFromEnv>;
  /** Without it, ideas follow only the clock. */
  weatherFor?: WeatherFor;
  /** How often a followed order is read. */
  livePace?: Pace;
  /** The deployed Git commit, for the logs. */
  commit?: string;
};

export function buildApp({ logger = false, checkDatabase, db, allowedOrigins = [], trustedProxies = [], simulatorSpeed = 1, tokensPerMinute = 60, candidates = [], caps = DEFAULT_CAPS, speech, weatherFor = async () => null, livePace = LIVE_PACE, commit = "unknown" }: Options = {}) {
  const app = Fastify({ logger, trustProxy: trustedProxies.length > 0 && trustedProxies, bodyLimit: 64 * 1024 });

  app.setErrorHandler((error, request, reply) => {
    const known = toApiError(error);
    if (known.status >= 500) logFailure(request.log, error);
    if (known.status === 401) reply.header("www-authenticate", "Bearer");
    if (known.status === 503) reply.header("retry-after", "2");
    return reply.code(known.status).send(errorBody(known));
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send(errorBody(new ApiError(404, "not_found", "There is nothing at this address."))));

  /** The process is running. Never touches the database. */
  app.get("/health", async () => ({ status: "ok" }));

  /** The database answers. Failure details stay out of the response, and only the error code is logged. */
  app.get("/ready", async (_request, reply) => {
    try {
      if (!checkDatabase) throw new Error("no database configured");
      await checkDatabase();
      return { status: "ready" };
    } catch (error) {
      app.log.warn({ code: (error as { code?: string }).code ?? "none" }, "database not ready");
      return reply.code(503).send({ status: "unavailable" });
    }
  });

  if (db) {
    /** The only way to find out who is calling. */
    const contextFor = async (authorization: string | undefined): Promise<Context> => {
      const token = /^Bearer (\S+)$/i.exec(authorization ?? "")?.[1];
      const account = token ? await authenticate(db, token) : null;
      if (!account) throw new ApiError(401, "unauthorized", "Send a valid bearer token.");
      return { db, account, simulatorSpeed };
    };
    app.register(async (api) => {
      await api.register(rateLimit, { global: true, max: 600, timeWindow: "1 minute" });
      registerAuth(api, { db, contextFor, tokensPerMinute });
      registerRoutes(api, { db, contextFor, tokensPerMinute, weatherFor });
      registerGroups(api, { db, contextFor });
      registerLiveOrder(api, { contextFor, pace: livePace });
      registerMcp(api, { contextFor, allowedOrigins });
      registerChat(api, { contextFor, candidates, caps, commit, weatherFor });
      registerVoice(api, { contextFor, caps, speech });
    });
  }
  return app;
}
