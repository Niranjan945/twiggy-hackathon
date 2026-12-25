import { checkDatabase, createDb, requireDatabaseUrl } from "@twiggy/db";
import { candidatesFromEnv } from "./agent/models.ts";
import { buildApp } from "./app.ts";
import { readConfig } from "./config.ts";

const env = readConfig(process.env);

// The restricted login, once scripts/create-app-role.ts has made it.
const { db, pool } = createDb(requireDatabaseUrl(false, process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL));
const app = buildApp({
  logger: true, checkDatabase: () => checkDatabase(pool), db,
  candidates: candidatesFromEnv(process.env),
  allowedOrigins: env.ALLOWED_ORIGINS, trustedProxies: env.TRUSTED_PROXIES, simulatorSpeed: env.SIMULATOR_SPEED,
  commit: env.COMMIT_SHA,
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
