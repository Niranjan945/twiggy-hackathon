import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/** scrypt with parameters that OWASP recommends (N=2^15, r=8, p=3): about 32 MB for each attempt. */
const [N, r, p, BYTES] = [2 ** 15, 8, 3, 32];
const derive = (password: string, salt: Buffer, cost: { N: number; r: number; p: number }) => new Promise<Buffer>((resolve, reject) =>
  // The same letters can be typed in two Unicode forms.
  scrypt(password.normalize("NFKC"), salt, BYTES, { ...cost, maxmem: 64 * 1024 * 1024 }, (error, key) => (error ? reject(error) : resolve(key))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return ["scrypt", N, r, p, salt.toString("base64url"), (await derive(password, salt, { N, r, p })).toString("base64url")].join("$");
}

const NOBODY = `scrypt$${N}$${r}$${p}$${Buffer.alloc(16).toString("base64url")}$${Buffer.alloc(BYTES).toString("base64url")}`;

/** Without a stored hash it still does the work, so that the time taken does not show which emails exist. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const [, n, blocks, parallel, salt, hash] = (stored ?? NOBODY).split("$");
  const key = await derive(password, Buffer.from(salt!, "base64url"), { N: Number(n), r: Number(blocks), p: Number(parallel) });
  return timingSafeEqual(key, Buffer.from(hash!, "base64url")) && stored !== null;
}
