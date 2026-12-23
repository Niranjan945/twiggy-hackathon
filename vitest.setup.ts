import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

/**
 * Creating a PostgreSQL takes most of a test run, so keep one empty copy per
 * PGlite version. Every test file starts from its own copy of it and still runs
 * the migrations itself. A separate process, so that a failure cannot end the
 * test run early and look like a pass.
 */
export default async function setup() {
  const { version } = JSON.parse(await readFile(path("./packages/db/node_modules/@electric-sql/pglite/package.json"), "utf8")) as { version: string };
  const folder = path("./node_modules/.cache/twiggy");
  const file = `${folder}/empty-pglite-${version}.tar`;
  if (!existsSync(file)) {
    await mkdir(folder, { recursive: true });
    const unfinished = `${file}.${process.pid}`;
    await promisify(execFile)(process.execPath, [path("./packages/db/scripts/empty-database.ts"), unfinished]);
    await rename(unfinished, file);
  }
  process.env.EMPTY_DATABASE = file;
}
