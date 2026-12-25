import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, expect, it } from "vitest";
import { pendingMigrations } from "./migrations.ts";
import * as schema from "./schema.ts";
import { newDatabase } from "./testing.ts";

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
let client: PGlite;
let copy: string;
const db = () => drizzle(client, { schema });
beforeEach(async () => {
  client = newDatabase();
  copy = await mkdtemp(join(tmpdir(), "twiggy-migrations-"));
  await cp(migrationsFolder, copy, { recursive: true });
});
afterEach(async () => {
  await client.close();
  await rm(copy, { recursive: true });
});

/** The history table every Drizzle project creates, here written by someone else. */
const foreignHistory = (createdAt: string) => client.exec(`
  create schema drizzle;
  create table drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint);
  insert into drizzle.__drizzle_migrations (hash, created_at) values ('someone-else', ${createdAt});`);

it("counts what is left to run, and can be repeated", async () => {
  const all = await pendingMigrations(db(), migrationsFolder);
  expect(all).toBeGreaterThan(0);
  await migrate(db(), { migrationsFolder });
  expect(await pendingMigrations(db(), migrationsFolder)).toBe(0);
  await migrate(db(), { migrationsFolder });
  expect(await pendingMigrations(db(), migrationsFolder)).toBe(0);
});

it("upgrades a database one migration at a time", async () => {
  const journal = JSON.parse(await readFile(join(copy, "meta/_journal.json"), "utf8"));
  for (let n = 1; n <= journal.entries.length; n++) {
    await writeFile(join(copy, "meta/_journal.json"), JSON.stringify({ ...journal, entries: journal.entries.slice(0, n) }));
    expect(await pendingMigrations(db(), copy)).toBe(1);
    await migrate(db(), { migrationsFolder: copy });
    expect(await pendingMigrations(db(), copy)).toBe(0);
  }
});

// Drizzle compares only dates: a newer history makes it skip every migration, an older one makes it run them all.
it.each(["9999999999999", "1"])("refuses another Drizzle project's database (history dated %s)", async (createdAt) => {
  await foreignHistory(createdAt);
  await expect(pendingMigrations(db(), migrationsFolder)).rejects.toThrow("does not match");
  await client.exec("create table invoices (id int)");
  await expect(pendingMigrations(db(), migrationsFolder)).rejects.toThrow("does not match");
});

it("refuses tables without a matching history", async () => {
  await client.exec("create table invoices (id int)");
  await expect(pendingMigrations(db(), migrationsFolder)).rejects.toThrow("1 tables not created");
  await foreignHistory("1");
  await client.exec("delete from drizzle.__drizzle_migrations");
  await expect(pendingMigrations(db(), migrationsFolder)).rejects.toThrow("1 tables not created");
});

it("refuses when an applied file was edited, is missing, or its tables are gone", async () => {
  await migrate(db(), { migrationsFolder: copy });
  const file = join(copy, "0000_foundation.sql");
  await writeFile(file, `${await readFile(file, "utf8")}\n-- edited`);
  await expect(pendingMigrations(db(), copy)).rejects.toThrow("does not match");
  await writeFile(join(copy, "meta/_journal.json"), JSON.stringify({ entries: [] }));
  await expect(pendingMigrations(db(), copy)).rejects.toThrow("does not match");
  await client.exec("drop schema public cascade; create schema public");
  await expect(pendingMigrations(db(), migrationsFolder)).rejects.toThrow("there are none");
});
