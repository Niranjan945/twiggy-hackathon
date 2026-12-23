// Creates the restricted login for the API and saves its address in .env.local as APP_DATABASE_URL.
// The password is generated here and never printed.
import { randomBytes } from "node:crypto";
import { appendFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createDb, requireDatabaseUrl } from "../src/client.ts";
import { pendingMigrations } from "../src/migrations.ts";
import { confirmTarget } from "./target.ts";

const url = requireDatabaseUrl(true);
confirmTarget(url);
const envFile = process.env.APP_ENV_FILE ?? fileURLToPath(new URL("../../../.env.local", import.meta.url));
if (/^APP_DATABASE_URL=/m.test(await readFile(envFile, "utf8"))) throw new Error("Stopped: APP_DATABASE_URL is already in the file");
const appUrl = new URL(process.env.DATABASE_URL ?? url);
appUrl.username = "twiggy_app";
appUrl.password = randomBytes(32).toString("hex");

const { db, pool } = createDb(url);
try {
  if (await pendingMigrations(db, fileURLToPath(new URL("../drizzle", import.meta.url))) !== 0) throw new Error("Stopped: run the migrations first");
  const grants = await readFile(new URL("../sql/app-role.sql", import.meta.url), "utf8");
  await db.transaction(async (tx) => {
    // Fails if the login exists, so an existing password is never replaced. An error would quote the statement.
    await tx.execute(`create role twiggy_app login password '${appUrl.password}'`).catch((error: Error) => {
      throw new Error(`Could not create the login (code ${(error.cause as { code?: string } | undefined)?.code ?? "unknown"})`);
    });
    await tx.execute(grants);
    // Saved before the commit: a login without a saved password would be useless.
    await appendFile(envFile, `\nAPP_DATABASE_URL="${appUrl.href}"\n`);
  });
} finally {
  await pool.end();
}

const app = createDb(requireDatabaseUrl(false, appUrl.href));
try {
  const { rows } = await app.pool.query("select current_user as login, current_setting('lock_timeout') as lock_limit, current_setting('statement_timeout') as statement_limit");
  console.log("The login works:", rows[0]);
  const refused = await app.pool.query("update dish set price_paise = 1 where false").then(() => false, (e: { code?: string }) => e.code === "42501");
  if (!refused) throw new Error("The login can change prices. Do not use it");
  console.log("Changing a price is refused, as it should be.");
} finally {
  await app.pool.end();
}
