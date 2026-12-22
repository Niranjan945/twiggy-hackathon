import { MAX_PAISE } from "@twiggy/core/pricing";
import { z } from "zod";
import { offerSourceEnum, offerStatusEnum } from "./schema.ts";

const amount = z.int().min(1).max(MAX_PAISE);
const common = {
  code: z.string().min(1),
  title: z.string().min(1),
  minSubtotalPaise: z.int().min(0).max(MAX_PAISE).optional(),
  exclusive: z.boolean().optional(),
  stackGroup: z.string().min(1).optional(),
  restaurantId: z.string().optional(),
  source: z.enum(offerSourceEnum.enumValues).optional(),
  sourceUrl: z.url().optional(),
  status: z.enum(offerStatusEnum.enumValues).optional(),
  verifiedAt: z.date().optional(),
  startsAt: z.date().optional(),
  expiresAt: z.date().optional(),
};

const offerInput = z.discriminatedUnion("kind", [
  z.strictObject({ ...common, kind: z.literal("amount_off"), amountPaise: amount }),
  z.strictObject({ ...common, kind: z.literal("cashback"), amountPaise: amount }),
  z.strictObject({ ...common, kind: z.literal("percent_off"), percentBps: z.int().min(1).max(10_000), maxDiscountPaise: amount.optional() }),
  z.strictObject({ ...common, kind: z.literal("free_delivery") }),
])
  .refine((o) => !o.startsAt || !o.expiresAt || o.startsAt < o.expiresAt, "startsAt must be before expiresAt")
  .refine((o) => o.source !== "live" || o.sourceUrl, "a live offer must name its source");

/**
 * Use this before inserting into the offer table. It applies the same rules as
 * the database, and rejects fields nothing evaluates yet, such as conditions.
 */
export const parseOffer = (input: unknown) => offerInput.parse(input);
