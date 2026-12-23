import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb, requireDatabaseUrl } from "../src/client.ts";
import { pendingMigrations } from "../src/migrations.ts";
import { confirmTarget } from "./target.ts";

const url = requireDatabaseUrl(true);
confirmTarget(url);
const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const { db, pool } = createDb(url);
try {
  const pending = await pendingMigrations(db, migrationsFolder);
  await migrate(db, { migrationsFolder });
  if (await pendingMigrations(db, migrationsFolder) !== 0) throw new Error("Some migrations were not applied");
  console.log(`Migrations are up to date. Applied now: ${pending}`);
} finally {
  await pool.end();
}
