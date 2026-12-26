import { DIETS, parseAllergen, type Allergen } from "@twiggy/core/policy";
import { MAX_PAISE } from "@twiggy/core/pricing";
import { findCity, issueToken, listCities, logIn, readProfile, revokeToken, signUp, updateProfile, type Db } from "@twiggy/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "./errors.ts";
import { toPaise, type Context } from "./operations.ts";
import { toOutput } from "./format-result.ts";

const rupees = z.number().min(0.01).max(MAX_PAISE / 100).nullable();
const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const profileInput = z.object({
  diet: z.enum(DIETS), allergens: z.array(z.string().max(40)).max(20), city: z.string().min(1).max(60),
  address: z.string().trim().min(5).max(200).nullable(), default_budget: rupees,
});
const signUpInput = profileInput.partial({ allergens: true, address: true, default_budget: true }).extend({
  name: z.string().trim().min(1).max(80), email, password: z.string().min(8).max(128),
});
const logInInput = z.object({ email, password: z.string().min(1).max(128) });

/** Refuses a word we cannot check: ignoring it would let the user believe they are protected. */
export function knownAllergens(words: string[]): Allergen[] {
  return [...new Set(words.flatMap((word) => {
    const known = parseAllergen(word);
    if (!known) throw new ApiError(400, "unknown_allergen", `We cannot check for this allergen: ${word}`);
    return known;
  }))];
}
export async function knownCity(db: Db, name: string): Promise<string> {
  const city = await findCity(db, name);
  if (!city) throw new ApiError(400, "unknown_city", "We have no restaurants in this city.", { cities: await listCities(db) });
  return city;
}

/**
 * Accounts of real people (TD-54). A login returns a bearer token, which also works for /mcp. There are no cookies,
 * so another website cannot act for a signed-in user. Test accounts from /api/eval/token have no password and no login.
 */
export function registerAuth(app: FastifyInstance, options: { db: Db; contextFor: (authorization: string | undefined) => Promise<Context>; tokensPerMinute: number }) {
  const { db, contextFor } = options;
  const byAddress = { config: { rateLimit: { max: options.tokensPerMinute, timeWindow: "1 minute" } } };
  // Guessing one person's password from many addresses. Counted before the check and given back after a right one,
  // so that many people can share a demo account, and guesses at the same moment still all count.
  const byEmail = app.createRateLimit({ max: 10, timeWindow: "15 minutes", keyGenerator: (request) => `login:${logInInput.parse(request.body).email}` });

  app.post("/api/auth/signup", byAddress, async (request, reply) => {
    const { name, email, password, allergens = [], address = null, default_budget = null, ...rest } = signUpInput.parse(request.body);
    const token = await signUp(db, {
      name, email, password,
      profile: { diet: rest.diet, allergens: knownAllergens(allergens), city: await knownCity(db, rest.city), address, defaultBudgetPaise: default_budget === null ? null : toPaise(default_budget) },
    });
    if (!token) throw new ApiError(409, "email_taken", "There is already an account with this email. Log in instead.");
    return reply.code(201).send({ token });
  });

  app.post("/api/auth/login", byAddress, async (request) => {
    const input = logInInput.parse(request.body);
    const used = await byEmail(request);
    if (!used.isAllowed && used.isExceeded) throw new ApiError(429, "too_many_requests", "Too many attempts for this email. Wait 15 minutes and try again.");
    const token = await logIn(db, input);
    if (!token) throw new ApiError(401, "wrong_login", "The email or password is not right.");
    await byEmail(request, { refund: true });
    return { token };
  });

  app.post("/api/auth/logout", async (request) => {
    await contextFor(request.headers.authorization);
    await revokeToken(db, request.headers.authorization!.split(" ")[1]!);
    return { logged_out: true };
  });

  /** A separate token for an AI app, so that logging out of the website does not disconnect it. */
  app.post("/api/auth/token", byAddress, async (request) => {
    const { account } = await contextFor(request.headers.authorization);
    onlyPeople(account);
    return { token: await issueToken(db, account.userId) };
  });

  app.get("/api/profile", async (request) => {
    const { account } = await contextFor(request.headers.authorization);
    return toOutput(await readProfile(db, account));
  });
  app.put("/api/profile", async (request) => {
    const { account } = await contextFor(request.headers.authorization);
    onlyPeople(account);
    const { default_budget, allergens, city, ...rest } = profileInput.partial().parse(request.body);
    await updateProfile(db, account.userId, {
      ...rest,
      ...(allergens && { allergens: knownAllergens(allergens) }), ...(city !== undefined && { city: await knownCity(db, city) }),
      ...(default_budget !== undefined && { defaultBudgetPaise: default_budget === null ? null : toPaise(default_budget) }),
    });
    return toOutput(await readProfile(db, (await contextFor(request.headers.authorization)).account));
  });
}

/** A test account keeps the profile it was created with. */
function onlyPeople(account: Context["account"]) {
  if (account.accountKind === "evaluator") throw new ApiError(403, "test_account", "A test account cannot be changed. Create another one, or sign up.");
}
