import { isIP } from "node:net";
import { z } from "zod";

const list = (text: string) => text.split(",").map((entry) => entry.trim()).filter(Boolean);

/**
 * An IP address, or a range such as 10.1.0.0/16. Checked here because Fastify's own parser reads "1" as the
 * address 0.0.0.1, so an old setting that counted proxies would be accepted without a word.
 */
export function isProxyAddress(entry: string): boolean {
  const [address = "", prefix, ...rest] = entry.split("/");
  const version = isIP(address);
  if (version === 0 || address.includes("%") || rest.length > 0) return false;
  // A prefix of 0 would trust everyone.
  return prefix === undefined || (/^[1-9]\d{0,2}$/.test(prefix) && Number(prefix) <= (version === 4 ? 32 : 128));
}

const schema = z.object({
  PORT: z.coerce.number().int().default(4000),
  HOST: z.string().default("127.0.0.1"),
  ALLOWED_ORIGINS: z.string().default("").transform(list),
  TRUSTED_PROXIES: z.string().default("").transform(list).superRefine((entries, context) => {
    for (const entry of entries) {
      if (!isProxyAddress(entry)) context.addIssue({ code: "custom", message: `"${entry}" is not an IP address or range. List the proxies themselves, not how many there are.` });
    }
  }),
  SIMULATOR_SPEED: z.coerce.number().min(1).max(100).default(1),
  COMMIT_SHA: z.string().regex(/^[0-9a-f]{7,64}$/i, "must be a Git commit SHA").default("unknown"),
});

/** The server's settings. Throws, so the server does not start, when one is wrong. */
export function readConfig(env: NodeJS.ProcessEnv) {
  return schema.parse({
    ...env,
    // Vercel and Railway name the deployed commit themselves. Empty means not set.
    COMMIT_SHA: env.COMMIT_SHA || env.VERCEL_GIT_COMMIT_SHA || env.RAILWAY_GIT_COMMIT_SHA || undefined,
  });
}
