import { checkDatabase, createDb, requireDatabaseUrl } from "@twiggy/db";
import { z } from "zod";
import { candidatesFromEnv } from "./agent/models.ts";
import { buildApp } from "./app.ts";

const env = z.object({
  PORT: z.coerce.number().int().default(4000),
  HOST: z.string().default("127.0.0.1"),
  ALLOWED_ORIGINS: z.string().default("").transform((s) => s.split(",").map((o) => o.trim()).filter(Boolean)),
  TRUSTED_PROXIES: z.coerce.number().int().min(0).max(5).default(0),
  SIMULATOR_SPEED: z.coerce.number().min(1).max(100).default(1),
}).parse(process.env);

// The restricted login, once scripts/create-app-role.ts has made it.
const { db, pool } = createDb(requireDatabaseUrl(false, process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL));
const app = buildApp({
  logger: true, checkDatabase: () => checkDatabase(pool), db,
  candidates: candidatesFromEnv(process.env),
  allowedOrigins: env.ALLOWED_ORIGINS, trustedProxies: env.TRUSTED_PROXIES, simulatorSpeed: env.SIMULATOR_SPEED,
});
app.addHook("onClose", () => pool.end());

async function shutDown() {
  // Hosts kill the process shortly after asking, so do not wait forever for a stuck request.
  setTimeout(() => process.exit(1), 10_000).unref();
  await app.close();
  process.exit(0);
}
process.once("SIGTERM", shutDown);
process.once("SIGINT", shutDown);

await app.listen({ port: env.PORT, host: env.HOST });
