import type { Socket } from "node:net";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.ts";

export function requireDatabaseUrl(direct = false, url = process.env[direct ? "DATABASE_URL_UNPOOLED" : "DATABASE_URL"]): string {
  const name = direct ? "DATABASE_URL_UNPOOLED" : "DATABASE_URL";
  if (!url) throw new Error(`${name} is not set`);
  // The error from new URL() would carry the whole string, password included.
  if (!URL.canParse(url)) throw new Error(`${name} is not a valid URL`);
  const parsed = new URL(url);
  // Say explicitly what pg already does for "require": verify the certificate.
  parsed.searchParams.set("sslmode", "verify-full");
  return parsed.toString();
}

/**
 * The time limits on the login (app-role.sql) need a database that is still
 * running. If it freezes or the network drops everything, only this side can
 * notice. Longer than those limits and than the pool keeps an idle connection.
 */
const SILENT_AFTER_MS = 12_000;

export function createDb(connectionString: string, silentAfterMs = SILENT_AFTER_MS) {
  const pool = new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: 5_000 });
  // Neon drops idle connections. Without this handler, that would crash the process.
  pool.on("error", (error: Error & { code?: string }) => {
    console.error("Idle database connection lost:", error.code ?? "connection closed");
  });
  // The handler above covers only idle connections. One lost during a transaction
  // needs its own; the query in progress still rejects, so nothing is hidden.
  pool.on("connect", (client) => {
    client.on("error", () => {});
    // Close the whole connection. Giving up on one query would return a connection
    // with an open transaction to the pool, for the next user to continue.
    const { stream } = (client as unknown as { connection: { stream: Socket } }).connection;
    stream.setTimeout(silentAfterMs, () => stream.destroy(new Error("Connection terminated: the database went silent")));
  });
  return { db: drizzle(pool, { schema }), pool };
}

/** One read-only round trip. Rejects within 7 seconds: 5 to connect, 2 to answer. */
export async function checkDatabase(pool: pg.Pool): Promise<void> {
  const query = { text: "select 1", query_timeout: 2_000 };
  await pool.query(query);
}
