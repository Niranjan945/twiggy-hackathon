import type { IncomingMessage, ServerResponse } from "node:http";
import { createApi } from "./create-api.ts";

// One app for each running instance: Vercel calls the function below for every request instead of opening a port.
const { app } = createApi(process.env);
const ready = app.ready();

export default async function handler(request: IncomingMessage, response: ServerResponse) {
  await ready;
  app.server.emit("request", request, response);
}
