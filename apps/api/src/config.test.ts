import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { buildApp } from "./app.ts";
import { readConfig } from "./config.ts";

/** The address our code would see for a request from this peer. */
async function seenAddress(trustedProxies: string[] | undefined, remoteAddress: string, forwarded: string) {
  const app = buildApp({ trustedProxies });
  app.get("/address", async (request) => request.ip);
  const { body } = await app.inject({ url: "/address", remoteAddress, headers: { "x-forwarded-for": forwarded } });
  await app.close();
  return body;
}

it("trusts no proxy unless one is configured", async () => {
  for (const TRUSTED_PROXIES of [undefined, "", " , "]) expect(readConfig({ TRUSTED_PROXIES }).TRUSTED_PROXIES).toEqual([]);
  expect(await seenAddress(undefined, "10.1.0.5", "203.0.113.9")).toBe("10.1.0.5");
  expect(await seenAddress(undefined, "127.0.0.1", "203.0.113.9")).toBe("127.0.0.1");
});

it("believes X-Forwarded-For only from a configured proxy", async () => {
  const proxies = readConfig({ TRUSTED_PROXIES: "10.1.0.0/16, 192.0.2.7,2001:db8::/32" }).TRUSTED_PROXIES;
  expect(proxies).toEqual(["10.1.0.0/16", "192.0.2.7", "2001:db8::/32"]);
  for (const proxy of ["10.1.0.5", "::ffff:10.1.0.5", "192.0.2.7", "2001:db8::1"]) {
    expect(await seenAddress(proxies, proxy, "203.0.113.9")).toBe("203.0.113.9");
  }
  // A client that connects directly, just outside each range, can write whatever it likes.
  for (const client of ["10.2.0.5", "192.0.2.8", "2001:db9::1", "198.51.100.1"]) {
    expect(await seenAddress(proxies, client, "203.0.113.9, 10.1.0.5")).toBe(client);
  }
});

it("ignores addresses that a client put in front of its own", async () => {
  // The proxies add on the right, so everything left of the first untrusted address is the client's invention.
  expect(await seenAddress(["10.1.0.0/16"], "10.1.0.5", "1.1.1.1, 203.0.113.9, 10.1.0.6")).toBe("203.0.113.9");
  expect(await seenAddress(["10.1.0.0/16"], "10.1.0.5", "10.1.0.9, 203.0.113.9")).toBe("203.0.113.9");
});

it("refuses proxy settings that are not addresses", () => {
  // "1" was the old meaning, a number of proxies. Fastify itself would read it as 0.0.0.1.
  for (const entry of ["1", "true", "*", "loopback", "proxy.example", "10.0.0", "10.0.0.256", "0.0.0.0/0", "::/0", "10.0.0.0/33", "10.0.0.0/", "10.0.0.0/8/8", "10.0.0.0/255.0.0.0", "2001:db8::/129", "fe80::1%eth0"]) {
    expect(() => readConfig({ TRUSTED_PROXIES: `10.1.0.5,${entry}` }), entry).toThrow("is not an IP address or range");
  }
});

it("does not start the server with a wrong proxy setting", () => {
  const { status, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL("./server.ts", import.meta.url))], {
    env: { ...process.env, DATABASE_URL: "postgresql://owner:s3cret@127.0.0.1:1/shop", PORT: "0", TRUSTED_PROXIES: "1" }, encoding: "utf8", timeout: 20_000,
  });
  expect(status).toBe(1);
  expect(stderr).toContain("TRUSTED_PROXIES");
  expect(stderr).not.toContain("s3cret");
}, 25_000);

it("listens where a host such as Railway asks it to, and only on this computer otherwise", async () => {
  expect(readConfig({ HOST: "0.0.0.0", PORT: "8080" })).toMatchObject({ HOST: "0.0.0.0", PORT: 8080 });
  expect(readConfig({})).toMatchObject({ HOST: "127.0.0.1", PORT: 4000 });
  expect(() => readConfig({ PORT: "not a port" })).toThrow();
});

it("names the deployed commit, from our own setting or the host's", () => {
  const [a, b, c] = ["a", "b", "c"].map((x) => x.repeat(40));
  expect(readConfig({}).COMMIT_SHA).toBe("unknown");
  expect(readConfig({ COMMIT_SHA: a, VERCEL_GIT_COMMIT_SHA: b }).COMMIT_SHA).toBe(a);
  expect(readConfig({ COMMIT_SHA: "", VERCEL_GIT_COMMIT_SHA: b }).COMMIT_SHA).toBe(b);
  expect(readConfig({ RAILWAY_GIT_COMMIT_SHA: c }).COMMIT_SHA).toBe(c);
  expect(() => readConfig({ COMMIT_SHA: "main" })).toThrow("must be a Git commit SHA");
});
