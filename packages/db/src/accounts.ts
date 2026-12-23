import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Allergen, Diet } from "@twiggy/core/policy";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Db } from "./dataset.ts";
import * as schema from "./schema.ts";

/** Long enough for the judging period of a single run. Each evaluator can create new ones. */
const TOKEN_DAYS = 30;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** The signed-in user. Built only from the stored token, never from a request or model output. */
export type Account = {
  userId: string;
  channel: "web" | "mcp_client";
  accountKind: "standard" | "evaluator";
  pricingMode: "evaluator" | "demo";
  diet: Diet;
  allergens: Allergen[];
  city: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  defaultBudgetPaise: number | null;
};

const CITY_NAMES: Record<string, string> = { bangalore: "Bengaluru", bombay: "Mumbai", madras: "Chennai", "new delhi": "Delhi" };

export async function listCities(db: Db): Promise<string[]> {
  const rows = await db.selectDistinct({ city: schema.restaurant.city }).from(schema.restaurant).orderBy(schema.restaurant.city);
  return rows.map((r) => r.city);
}

/** The dataset's spelling of a city, or null if we have no restaurants there. */
export async function findCity(db: Db, name: string): Promise<string | null> {
  const wanted = name.trim().toLowerCase();
  const known = (CITY_NAMES[wanted] ?? wanted).toLowerCase();
  return (await listCities(db)).find((city) => city.toLowerCase() === known) ?? null;
}

export async function issueToken(db: Db, userId: string, channel: Account["channel"]): Promise<string> {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  await db.insert(schema.accessToken).values({
    userId, channel, tokenHash: hashToken(token), expiresAt: sql`now() + make_interval(days => ${TOKEN_DAYS})`,
  });
  return token;
}

/** A fresh user on dataset prices, whose budget is a hard ceiling (TD-23, TD-25). */
export async function createEvaluator(db: Db, input: {
  diet: Diet; allergens: Allergen[]; city: string; budgetPaise: number; channel?: Account["channel"];
}): Promise<string> {
  return db.transaction(async (tx) => {
    const id = randomUUID();
    await tx.insert(schema.user).values({ id, name: "Evaluator", email: `${id}@evaluator.invalid` });
    await tx.insert(schema.profile).values({
      userId: id, accountKind: "evaluator", pricingMode: "evaluator",
      diet: input.diet, allergens: input.allergens, city: input.city, defaultBudgetPaise: input.budgetPaise,
    });
    return issueToken(tx, id, input.channel ?? "mcp_client");
  });
}

/** Unknown, expired and revoked tokens all look the same. */
export async function authenticate(db: Db, token: string): Promise<Account | null> {
  const { accessToken, profile } = schema;
  const [account] = await db.select({
    userId: profile.userId, channel: accessToken.channel, accountKind: profile.accountKind, pricingMode: profile.pricingMode,
    diet: profile.diet, allergens: profile.allergens, city: profile.city, address: profile.address,
    lat: profile.lat, lng: profile.lng, defaultBudgetPaise: profile.defaultBudgetPaise,
  }).from(accessToken).innerJoin(profile, eq(profile.userId, accessToken.userId))
    .where(and(eq(accessToken.tokenHash, hashToken(token)), isNull(accessToken.revokedAt), gt(accessToken.expiresAt, sql`now()`)));
  return account ?? null;
}

/** An evaluator's budget is a ceiling. For everyone else the saved budget is only a target. */
export const hardBudget = (account: Account) => (account.accountKind === "evaluator" ? account.defaultBudgetPaise : null);
