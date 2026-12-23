// Test helper: writes a copy of an empty in-memory PostgreSQL to the given file.
import { writeFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const [file] = process.argv.slice(2);
if (!file) throw new Error("Usage: empty-database.ts <file>");
const client = new PGlite();
// Without this, Node sees nothing left to wait for and exits quietly, with no file.
await client.query("select 1");
const copy = await client.dumpDataDir("none");
await writeFile(file, new Uint8Array(await copy.arrayBuffer()));
