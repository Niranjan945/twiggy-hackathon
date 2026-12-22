import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import type { Db } from "./dataset.ts";

/**
 * Returns how many of our migrations still have to run. Throws if the database
 * is not ours: every Drizzle project uses the same history table name, and
 * Drizzle itself compares only dates, so the recorded hashes must match our files.
 */
export async function pendingMigrations(db: Db, migrationsFolder: string): Promise<number> {
  const ours = readMigrationFiles({ migrationsFolder }).map((m) => m.hash);
  const [found] = await db.select({
    history: sql<boolean>`to_regclass('drizzle.__drizzle_migrations') is not null`,
    tables: sql<number>`(select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p'))`,
  }).from(sql`(select 1) as one`);
  const applied = found!.history
    ? await db.select({ hash: sql<string>`hash` }).from(sql`drizzle.__drizzle_migrations`).orderBy(sql`id`)
    : [];

  if (applied.some(({ hash }, i) => hash !== ours[i])) {
    throw new Error("Stopped: the migration history does not match these files. This database belongs to another project or version");
  }
  if (applied.length === 0 && found!.tables > 0) {
    throw new Error(`Stopped: the database has ${found!.tables} tables not created by these migrations`);
  }
  if (applied.length > 0 && found!.tables === 0) {
    throw new Error("Stopped: the migration history says tables exist, but there are none");
  }
  return ours.length - applied.length;
}
