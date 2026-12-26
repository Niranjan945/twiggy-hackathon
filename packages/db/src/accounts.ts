import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Allergen, Diet } from "@twiggy/core/policy";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Db } from "./dataset.ts";
import { hashPassword, verifyPassword } from "./passwords.ts";
import * as schema from "./schema.ts";

/** Long enough for the judging period of a single run. Each evaluator can create new ones. */
const TOKEN_DAYS = 30;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** The signed-in user. Built only from the stored token, never from a request or model output. */
export type Account = {
  userId: string;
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

export async function issueToken(db: Db, userId: string): Promise<string> {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  await db.insert(schema.accessToken).values({
    userId, tokenHash: hashToken(token), expiresAt: sql`now() + make_interval(days => ${TOKEN_DAYS})`,
  });
  return token;
}

/** A fresh user on dataset prices. A budget, if given, is a hard ceiling (TD-23, TD-25, TD-46). */
export async function createEvaluator(db: Db, input: {
  diet: Diet; allergens: Allergen[]; city: string; budgetPaise: number | null;
}): Promise<string> {
  return db.transaction(async (tx) => {
    const id = randomUUID();
    await tx.insert(schema.user).values({ id, name: "Evaluator", email: `${id}@evaluator.invalid` });
    await tx.insert(schema.profile).values({
      userId: id, accountKind: "evaluator", pricingMode: "evaluator",
      diet: input.diet, allergens: input.allergens, city: input.city, defaultBudgetPaise: input.budgetPaise,
    });
    return issueToken(tx, id);
  });
}

export type ProfileInput = { diet: Diet; allergens: Allergen[]; city: string; address: string | null; defaultBudgetPaise: number | null };

/** A real person's account. Returns a token, or null if the email is taken. */
export async function signUp(db: Db, input: { name: string; email: string; password: string; profile: ProfileInput }): Promise<string | null> {
  const password = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const id = randomUUID();
    const [created] = await tx.insert(schema.user).values({ id, name: input.name, email: input.email }).onConflictDoNothing({ target: schema.user.email }).returning({ id: schema.user.id });
    if (!created) return null;
    await tx.insert(schema.account).values({ id: randomUUID(), userId: id, accountId: id, providerId: "credential", password });
    await tx.insert(schema.profile).values({ userId: id, accountKind: "standard", ...input.profile });
    return issueToken(tx, id);
  });
}

/** A new token, or null. Never says whether the email or the password was wrong. */
export async function logIn(db: Db, input: { email: string; password: string }): Promise<string | null> {
  const [found] = await db.select({ userId: schema.user.id, password: schema.account.password }).from(schema.user)
    .innerJoin(schema.account, and(eq(schema.account.userId, schema.user.id), eq(schema.account.providerId, "credential"))).where(eq(schema.user.email, input.email));
  return await verifyPassword(input.password, found?.password ?? null) ? issueToken(db, found!.userId) : null;
}

export async function revokeToken(db: Db, token: string): Promise<void> {
  await db.update(schema.accessToken).set({ revokedAt: sql`now()` }).where(and(eq(schema.accessToken.tokenHash, hashToken(token)), isNull(schema.accessToken.revokedAt)));
}

export async function readProfile(db: Db, account: Account) {
  const [person] = await db.select({ name: schema.user.name, email: schema.user.email }).from(schema.user).where(eq(schema.user.id, account.userId));
  const { accountKind, diet, allergens, city, address, defaultBudgetPaise } = account;
  return { ...person!, accountKind, diet, allergens, city, address, defaultBudgetPaise };
}

/** An address in another city makes no sense, so changing only the city clears it. */
export async function updateProfile(db: Db, userId: string, change: Partial<ProfileInput>): Promise<void> {
  const { profile } = schema;
  await db.update(profile).set({
    ...change,
    ...(change.city !== undefined && change.address === undefined && { address: sql`case when ${profile.city} = ${change.city} then ${profile.address} end` }),
    updatedAt: sql`now()`,
  }).where(eq(profile.userId, userId));
}

/** Unknown, expired and revoked tokens all look the same. */
export async function authenticate(db: Db, token: string): Promise<Account | null> {
  const { accessToken, profile } = schema;
  const [account] = await db.select({
    userId: profile.userId, accountKind: profile.accountKind, pricingMode: profile.pricingMode,
    diet: profile.diet, allergens: profile.allergens, city: profile.city, address: profile.address,
    lat: profile.lat, lng: profile.lng, defaultBudgetPaise: profile.defaultBudgetPaise,
  }).from(accessToken).innerJoin(profile, eq(profile.userId, accessToken.userId))
    .where(and(eq(accessToken.tokenHash, hashToken(token)), isNull(accessToken.revokedAt), gt(accessToken.expiresAt, sql`now()`)));
  return account ?? null;
}

/**
 * Closes an account but keeps its orders. Removes the name, email, address and
 * every way to sign in. Not removed: the address inside past orders, which are
 * frozen, and chat messages. Erasing those takes the database owner.
 */
export async function deactivateAccount(db: Db, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(schema.user).set({ name: "Closed account", email: `${userId}@closed.invalid`, emailVerified: false, image: null, updatedAt: sql`now()` })
      .where(eq(schema.user.id, userId));
    await tx.update(schema.profile).set({ address: null, lat: null, lng: null, updatedAt: sql`now()` }).where(eq(schema.profile.userId, userId));
    await tx.update(schema.accessToken).set({ revokedAt: sql`now()` }).where(and(eq(schema.accessToken.userId, userId), isNull(schema.accessToken.revokedAt)));
    await tx.update(schema.groupOrder).set({ closedAt: sql`now()` }).where(and(eq(schema.groupOrder.hostId, userId), isNull(schema.groupOrder.closedAt)));
    await tx.update(schema.groupMember).set({ name: "Closed account" }).where(eq(schema.groupMember.userId, userId));
    await tx.delete(schema.session).where(eq(schema.session.userId, userId));
    await tx.delete(schema.account).where(eq(schema.account.userId, userId));
  });
}

/** An evaluator's budget is a ceiling. For everyone else the saved budget is only a target. */
export const hardBudget = (account: Account) => (account.accountKind === "evaluator" ? account.defaultBudgetPaise : null);
