import { fork } from "node:child_process";
import { once } from "node:events";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { fileURLToPath } from "node:url";
import { checkDatabase, createDb, requireDatabaseUrl } from "@twiggy/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.ts";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

const message = (type: string, body: Buffer) => {
  const length = Buffer.alloc(4);
  length.writeInt32BE(body.length + 4);
  return Buffer.concat([Buffer.from(type), length, body]);
};
const READY = message("Z", Buffer.from("I"));
const LOGIN_OK = Buffer.concat([message("R", Buffer.alloc(4)), READY]);
const QUERY_OK = Buffer.concat([message("C", Buffer.from("SELECT 1\0")), READY]);

/** Speaks just enough of the PostgreSQL protocol to log in and answer a query. */
async function fakeDatabase(options: { answers: "everything" | "login" | "nothing" }) {
  const sockets = new Set<Socket>();
  const queries: string[] = [];
  const server = createServer((socket) => {
    sockets.add(socket);
    let loggedIn = false;
    socket.on("error", () => {}).on("close", () => sockets.delete(socket)).on("data", (data: Buffer) => {
      if (options.answers === "nothing") return;
      if (!loggedIn) {
        loggedIn = true;
        socket.write(LOGIN_OK);
      } else if (data[0] === "Q".charCodeAt(0)) {
        queries.push(data.subarray(5, -1).toString());
        if (options.answers === "everything") socket.write(QUERY_OK);
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const dropConnections = () => sockets.forEach((s) => s.destroy());
  cleanups.push(() => { dropConnections(); server.close(); });
  return { url: `postgresql://owner:s3cret@127.0.0.1:${(server.address() as AddressInfo).port}/shop`, queries, dropConnections };
}

function appFor(url: string) {
  const { pool } = createDb(url);
  const app = buildApp({ checkDatabase: () => checkDatabase(pool) });
  app.addHook("onClose", () => pool.end());
  cleanups.push(() => app.close());
  return { app, pool };
}

async function expectUnavailable(app: ReturnType<typeof buildApp>) {
  const ready = await app.inject("/ready");
  expect([ready.statusCode, ready.body]).toEqual([503, '{"status":"unavailable"}']);
  const health = await app.inject("/health");
  expect([health.statusCode, health.body]).toEqual([200, '{"status":"ok"}']);
}

describe("health and readiness", () => {
  it("is ready after one read-only query, and health never asks the database", async () => {
    const database = await fakeDatabase({ answers: "everything" });
    const { app } = appFor(database.url);
    expect((await app.inject("/health")).json()).toEqual({ status: "ok" });
    expect(database.queries).toEqual([]);
    const ready = await app.inject("/ready");
    expect([ready.statusCode, ready.json()]).toEqual([200, { status: "ready" }]);
    expect(database.queries).toEqual(["select 1"]);
  });

  it("is unavailable when nothing is configured or the connection is refused", async () => {
    await expectUnavailable(buildApp());
    await expectUnavailable(appFor("postgresql://owner:s3cret@127.0.0.1:1/shop").app);
  });

  it("gives up on a database that stops answering, before or after login", async () => {
    await Promise.all((["login", "nothing"] as const).map(async (answers) => {
      const { app } = appFor((await fakeDatabase({ answers })).url);
      const started = Date.now();
      await expectUnavailable(app);
      expect(Date.now() - started).toBeLessThan(7_500);
    }));
  });

  it("survives a dropped idle connection and reconnects", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const database = await fakeDatabase({ answers: "everything" });
    const { app, pool } = appFor(database.url);
    expect((await app.inject("/ready")).statusCode).toBe(200);
    expect(pool.idleCount).toBe(1);
    database.dropConnections();
    await vi.waitFor(() => expect(log).toHaveBeenCalledOnce());
    expect(log.mock.calls.flat().join(" ")).not.toMatch(/s3cret|127\.0\.0\.1/);
    expect((await app.inject("/ready")).statusCode).toBe(200);
  });
});

it("survives a connection lost during a transaction, and reconnects", async () => {
  const database = await fakeDatabase({ answers: "everything" });
  const { db, pool } = createDb(database.url);
  cleanups.push(() => pool.end());
  // Without its own error handler, a connection in use would crash the whole process.
  await expect(db.transaction(async () => {
    expect(database.queries).toEqual(["begin"]);
    database.dropConnections();
    await new Promise((resolve) => setTimeout(resolve, 100));
  })).rejects.toThrow();
  await checkDatabase(pool);
  expect(pool.totalCount).toBe(1);
});

it("drops a connection that falls silent during a transaction, and never reuses it", async () => {
  const options: { answers: "everything" | "login" } = { answers: "everything" };
  const database = await fakeDatabase(options);
  const { db, pool } = createDb(database.url, 300);
  cleanups.push(() => pool.end());
  await expect(db.transaction(async (tx) => {
    options.answers = "login";
    await tx.execute("select 2");
  })).rejects.toThrow();
  // Reusing it would continue the old transaction for the next user.
  expect(pool.totalCount).toBe(0);
  options.answers = "everything";
  await checkDatabase(pool);
  expect(database.queries).toEqual(["begin", "select 2", "select 1"]);
}, 5_000);

it("never repeats a malformed database URL, which could hold a password", () => {
  vi.stubEnv("DATABASE_URL", "postgresql://owner:s3cret@bad host/shop");
  cleanups.push(() => vi.unstubAllEnvs());
  let error: unknown;
  try { requireDatabaseUrl(); } catch (e) { error = e; }
  expect(String(error)).toBe("Error: DATABASE_URL is not a valid URL");
  expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain("s3cret");
});

it("the real server stays up without a database and shuts down cleanly", async () => {
  // Windows cannot deliver SIGTERM to a handler, so a preload raises it inside the process.
  const preload = "data:text/javascript,process.once('message',(s)=>{process.disconnect();process.emit(s)})";
  const child = fork(fileURLToPath(new URL("./server.ts", import.meta.url)), [], {
    execArgv: ["--import", preload], silent: true,
    env: { ...process.env, DATABASE_URL: "postgresql://owner:s3cret@127.0.0.1:1/shop", PORT: "0", HOST: "127.0.0.1" },
  });
  cleanups.push(() => child.kill());
  let output = "";
  child.stdout!.on("data", (d) => { output += d; });
  child.stderr!.on("data", (d) => { output += d; });
  const origin = await vi.waitFor(() => {
    const match = /http:\/\/127\.0\.0\.1:\d+/.exec(output);
    if (!match) throw new Error(`not listening yet: ${output}`);
    return match[0];
  }, 20_000);

  const ready = await fetch(`${origin}/ready`);
  expect([ready.status, await ready.text()]).toEqual([503, '{"status":"unavailable"}']);
  expect((await fetch(`${origin}/health`)).status).toBe(200);

  const exited = once(child, "exit");
  child.send("SIGTERM");
  expect(await exited).toEqual([0, null]);
  expect(output).not.toContain("s3cret");
});
