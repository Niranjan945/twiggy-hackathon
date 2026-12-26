import { createApi } from "./create-api.ts";

const { app, env } = createApi(process.env);

async function shutDown() {
  // Hosts kill the process shortly after asking, so do not wait forever for a stuck request.
  setTimeout(() => process.exit(1), 10_000).unref();
  await app.close();
  process.exit(0);
}
process.once("SIGTERM", shutDown);
process.once("SIGINT", shutDown);

await app.listen({ port: env.PORT, host: env.HOST });
