import { createDb, requireDatabaseUrl } from "../src/client.ts";
import { importDataset } from "../src/dataset.ts";
import { loadDataset } from "./load-dataset.ts";
import { confirmTarget } from "./target.ts";

const url = requireDatabaseUrl(true);
confirmTarget(url);
const data = await loadDataset();
const { db, pool } = createDb(url);
try {
  console.log("Import finished:", await importDataset(db, data));
} finally {
  await pool.end();
}
