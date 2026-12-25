import { defineConfig } from "vitest/config";

export default defineConfig({
  // Each file runs its own PostgreSQL. One per core starves the tests that check time limits.
  test: { maxWorkers: "50%", globalSetup: "./vitest.setup.ts", include: ["packages/**/*.test.ts", "apps/**/*.test.ts"], testTimeout: 30_000, hookTimeout: 60_000 },
});
