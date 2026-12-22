import { checkDatabase, createDb, requireDatabaseUrl } from "@twiggy/db";
import { buildApp } from "./app.ts";

const { pool } = createDb(requireDatabaseUrl());
const app = buildApp({ logger: true, checkDatabase: () => checkDatabase(pool) });
app.addHook("onClose", () => pool.end());

async function shutDown() {
  // Hosts kill the process shortly after asking, so do not wait forever for a stuck request.
  setTimeout(() => process.exit(1), 10_000).unref();
  await app.close();
  process.exit(0);
}
process.once("SIGTERM", shutDown);
process.once("SIGINT", shutDown);

await app.listen({ port: Number(process.env.PORT ?? 4000), host: process.env.HOST ?? "127.0.0.1" });
