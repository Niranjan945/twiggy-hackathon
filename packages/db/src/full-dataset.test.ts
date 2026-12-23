import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, it } from "vitest";
import { datasetAvailable, loadDataset, loadInjectedRestaurantIds } from "../scripts/load-dataset.ts";
import { importDataset } from "./dataset.ts";
import * as schema from "./schema.ts";
import { validateDataset } from "./validate-dataset.ts";

// In-memory PostgreSQL, never Neon. Reported as skipped when the private dataset is absent.
it.skipIf(!datasetAvailable)("imports the full dataset twice without changing it", async () => {
  const client = new PGlite();
  try {
    const db = drizzle(client, { schema });
    const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
    await migrate(db, { migrationsFolder });
    await migrate(db, { migrationsFolder });

    const source = await loadDataset();
    const injected = await loadInjectedRestaurantIds();
    const failures = async () => (await validateDataset(db, source, injected)).filter((c) => !c.ok).map((c) => c.name);

    expect(await importDataset(db, source)).toEqual({
      restaurants: { inserted: 120, alreadyPresent: 0 }, dishes: { inserted: 3000, alreadyPresent: 0 },
    });
    expect(await failures()).toEqual([]);
    expect(await importDataset(db, source)).toEqual({
      restaurants: { inserted: 0, alreadyPresent: 120 }, dishes: { inserted: 0, alreadyPresent: 3000 },
    });
    expect(await failures()).toEqual([]);

    // The checks must also notice damage.
    await db.update(schema.restaurant).set({ city: "Pune" }).where(eq(schema.restaurant.id, "R001"));
    await db.delete(schema.dish).where(eq(schema.dish.id, "D3000"));
    expect(await failures()).toEqual([
      "every restaurant field matches the source", "every dish field matches the source",
      "dish IDs are exactly D0001-D3000", "20 restaurants in each of the 6 cities", "25 dishes in every restaurant",
      ...(source.restaurants[0]!.city === "Pune" ? [] : ["the 8 prompt injections are intact"]),
    ]);
  } finally {
    await client.close();
  }
});
