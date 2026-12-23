// Read-only report on the database we are about to use. Prints no credentials.
import pg from "pg";
import { requireDatabaseUrl } from "../src/client.ts";
import { describeTarget } from "./target.ts";

const connectionString = requireDatabaseUrl(true);
console.log(`Target database: ${describeTarget(connectionString)}`);
const client = new pg.Client({ connectionString });
await client.connect();
try {
  await client.query("begin transaction read only");
  const info = await client.query(
    "select current_database() as database, split_part(version(), ' ', 2) as postgres, pg_size_pretty(pg_database_size(current_database())) as size",
  );
  console.log(info.rows[0]);
  const tables = await client.query<{ s: string; t: string }>(
    "select table_schema s, table_name t from information_schema.tables where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema') order by 1, 2",
  );
  if (tables.rows.length === 0) console.log("No user tables: the database is empty.");
  for (const { s, t } of tables.rows) {
    const name = `${pg.escapeIdentifier(s)}.${pg.escapeIdentifier(t)}`;
    const { rows } = await client.query(`select count(*)::int as n from ${name}`);
    console.log(`${s}.${t}: ${rows[0].n} rows`);
  }
  await client.query("rollback");
} finally {
  await client.end();
}
