// Read-only. Compares the database with the source files and exits with an error on any difference.
import { createDb, requireDatabaseUrl } from "../src/client.ts";
import { validateDataset } from "../src/validate-dataset.ts";
import { loadDataset, loadInjectedRestaurantIds } from "./load-dataset.ts";
import { describeTarget } from "./target.ts";

const url = requireDatabaseUrl(true);
console.log(`Target database: ${describeTarget(url)}`);
const { db, pool } = createDb(url);
try {
  for (const { name, ok } of await validateDataset(db, await loadDataset(), await loadInjectedRestaurantIds())) {
    console.log(ok ? "PASS" : "FAIL", name);
    if (!ok) process.exitCode = 1;
  }
} finally {
  await pool.end();
}
