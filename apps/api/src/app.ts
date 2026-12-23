import Fastify from "fastify";

type Options = { logger?: boolean; checkDatabase?: () => Promise<void> };

/** Foundation only: commerce routes and /mcp come in the next phase. */
export function buildApp({ logger = false, checkDatabase }: Options = {}) {
  const app = Fastify({ logger });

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

  return app;
}
