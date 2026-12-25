import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.ts";

export function requireDatabaseUrl(direct = false): string {
  const name = direct ? "DATABASE_URL_UNPOOLED" : "DATABASE_URL";
  const url = process.env[name];
  if (!url) throw new Error(`${name} is not set`);
  // The error from new URL() would carry the whole string, password included.
  if (!URL.canParse(url)) throw new Error(`${name} is not a valid URL`);
  const parsed = new URL(url);
  // Say explicitly what pg already does for "require": verify the certificate.
  parsed.searchParams.set("sslmode", "verify-full");
  return parsed.toString();
}

export function createDb(connectionString: string) {
  const pool = new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: 5_000 });
  // Neon drops idle connections. Without this handler, that would crash the process.
  pool.on("error", (error: Error & { code?: string }) => {
    console.error("Idle database connection lost:", error.code ?? "connection closed");
  });
  // The handler above covers only idle connections. One lost during a transaction
  // needs its own; the query in progress still rejects, so nothing is hidden.
  pool.on("connect", (client) => client.on("error", () => {}));
  return { db: drizzle(pool, { schema }), pool };
}

/** One read-only round trip. Rejects within 7 seconds: 5 to connect, 2 to answer. */
export async function checkDatabase(pool: pg.Pool): Promise<void> {
  const query = { text: "select 1", query_timeout: 2_000 };
  await pool.query(query);
}
