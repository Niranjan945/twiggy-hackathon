// Undoes the migrations and the restricted login. Refuses if there are accounts or orders.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createDb, requireDatabaseUrl } from "../src/client.ts";
import { pendingMigrations } from "../src/migrations.ts";
import { confirmTarget } from "./target.ts";

const url = requireDatabaseUrl(true);
confirmTarget(url);
const { db, pool } = createDb(url);
try {
  const pending = await pendingMigrations(db, fileURLToPath(new URL("../drizzle", import.meta.url)));
  if (pending !== 0) throw new Error(`Stopped: ${pending} migrations are not applied, so rollback.sql does not match this database`);
  const undo = await readFile(new URL("../sql/rollback.sql", import.meta.url), "utf8");
  // The reason alone: Drizzle's own message would repeat the whole file.
  await db.transaction(async (tx) => { await tx.execute(undo); })
    .catch((error: Error) => { throw new Error(`Nothing was changed. ${(error.cause as Error | undefined)?.message ?? error.message}`); });
  console.log("Removed the tables, functions, types, migration history and login. Nothing else was touched.");
} finally {
  await pool.end();
}
