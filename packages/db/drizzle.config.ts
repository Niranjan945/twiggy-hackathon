import { defineConfig } from "drizzle-kit";

// Used only to generate SQL. Migrations run through scripts/migrate.ts.
export default defineConfig({ dialect: "postgresql", schema: "./src/schema.ts", out: "./drizzle" });
