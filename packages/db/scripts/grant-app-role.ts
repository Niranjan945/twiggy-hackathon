// After a migration that adds a table: gives the existing restricted login its rights on it, from sql/app-role.sql.
// Repeating a grant changes nothing. Needs the team's approval on Neon.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createDb, requireDatabaseUrl } from "../src/client.ts";
import { pendingMigrations } from "../src/migrations.ts";
import { confirmTarget } from "./target.ts";

const url = requireDatabaseUrl(true);
confirmTarget(url);
const { db, pool } = createDb(url);
try {
  if (await pendingMigrations(db, fileURLToPath(new URL("../drizzle", import.meta.url))) !== 0) throw new Error("Stopped: run the migrations first");
  const grants = await readFile(new URL("../sql/app-role.sql", import.meta.url), "utf8");
  await db.transaction(async (tx) => { await tx.execute(grants); });
  const { rows } = await pool.query(`select has_table_privilege('twiggy_app', 'group_pick', 'insert') as can_choose, has_table_privilege('twiggy_app', 'group_order', 'delete') as can_delete_groups, has_table_privilege('twiggy_app', 'dish', 'update') as can_change_dishes`);
  console.log("Rights of the login:", rows[0]);
} finally {
  await pool.end();
}
