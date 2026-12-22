import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb, requireDatabaseUrl } from "../src/client.ts";
import { confirmTarget } from "./target.ts";

const url = requireDatabaseUrl(true);
confirmTarget(url);
const { db, pool } = createDb(url);
try {
  // Refuse to touch a database that already holds someone else's tables.
  const { rows } = await pool.query<{ ours: boolean; tables: number }>(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as ours, (select count(*)::int from information_schema.tables where table_schema = 'public') as tables",
  );
  if (!rows[0]!.ours && rows[0]!.tables > 0) {
    throw new Error(`Stopped: the database has ${rows[0]!.tables} tables not created by these migrations`);
  }
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  console.log("Migrations are up to date");
} finally {
  await pool.end();
}
