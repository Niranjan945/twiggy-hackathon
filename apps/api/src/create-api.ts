import { checkDatabase, createDb, requireDatabaseUrl } from "@twiggy/db";
import { candidatesFromEnv } from "./agent/models.ts";
import { buildApp } from "./app.ts";
import { readConfig } from "./config.ts";
import { openMeteo } from "./moment.ts";
import { speechFromEnv } from "./voice/sarvam.ts";

/** The API with the settings of this process. The same for our own server and for Vercel. */
export function createApi(processEnv: NodeJS.ProcessEnv) {
  const env = readConfig(processEnv);
  // The restricted login, once scripts/create-app-role.ts has made it.
  const { db, pool } = createDb(requireDatabaseUrl(false, processEnv.APP_DATABASE_URL ?? processEnv.DATABASE_URL));
  const app = buildApp({
    logger: true, checkDatabase: () => checkDatabase(pool), db,
    candidates: candidatesFromEnv(processEnv), speech: speechFromEnv(processEnv), weatherFor: openMeteo(),
    allowedOrigins: env.ALLOWED_ORIGINS, trustedProxies: env.TRUSTED_PROXIES, simulatorSpeed: env.SIMULATOR_SPEED,
    commit: env.COMMIT_SHA,
  });
  app.addHook("onClose", () => pool.end());
  return { app, env };
}
