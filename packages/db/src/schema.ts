import { sql } from "drizzle-orm";
import {
  boolean, check, doublePrecision, foreignKey, index, integer, jsonb, numeric,
  pgEnum, pgTable, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at("created_at").notNull().defaultNow();
const updatedAt = () => at("updated_at").notNull().defaultNow();

export const dietEnum = pgEnum("diet", ["veg", "eggetarian", "jain", "nonveg"]);
export const vegTypeEnum = pgEnum("veg_type", ["veg", "egg", "nonveg"]);
export const allergenEnum = pgEnum("allergen", [
  "dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish",
]);
export const accountKindEnum = pgEnum("account_kind", ["standard", "evaluator"]);
export const pricingModeEnum = pgEnum("pricing_mode", ["evaluator", "demo"]);
export const cartStatusEnum = pgEnum("cart_status", ["active", "ordered"]);
export const approvalMethodEnum = pgEnum("approval_method", ["web", "mcp_client"]);
export const offerStatusEnum = pgEnum("offer_status", [
  "verified", "unverified", "expired", "ineligible", "requires_user_verification",
]);
export const offerSourceEnum = pgEnum("offer_source", ["simulated", "live"]);

// --- Login: core tables expected by Better Auth ---

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

const userId = () => text("user_id").notNull().references(() => user.id, { onDelete: "cascade" });

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  userId: userId(),
  token: text("token").notNull().unique(),
  expiresAt: at("expires_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("session_user_idx").on(t.userId)]);

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  userId: userId(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: at("access_token_expires_at"),
  refreshTokenExpiresAt: at("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("account_user_idx").on(t.userId)]);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: at("expires_at").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("verification_identifier_idx").on(t.identifier)]);

// --- Twiggy accounts ---

/**
 * accountKind and pricingMode are set only by trusted server code and never read
 * from a request, tool argument or model output. The check keeps an evaluator
 * account on evaluator pricing; it cannot stop server code changing accountKind.
 */
export const profile = pgTable("profile", {
  userId: userId().primaryKey(),
  accountKind: accountKindEnum("account_kind").notNull().default("standard"),
  pricingMode: pricingModeEnum("pricing_mode").notNull().default("evaluator"),
  diet: dietEnum("diet").notNull(),
  allergens: allergenEnum("allergens").array().notNull().default(sql`'{}'`),
  city: text("city").notNull(),
  address: text("address"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  defaultBudgetPaise: integer("default_budget_paise"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("profile_evaluator_pricing", sql`${t.accountKind} <> 'evaluator' or ${t.pricingMode} = 'evaluator'`),
  check("profile_budget_positive", sql`${t.defaultBudgetPaise} > 0`),
]);

/** Bearer tokens for MCP and the API. Only a SHA-256 hash is stored. */
export const accessToken = pgTable("access_token", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: at("expires_at").notNull(),
  revokedAt: at("revoked_at"),
  createdAt: createdAt(),
}, (t) => [index("access_token_user_idx").on(t.userId)]);

// --- Catalogue: imported from the competition dataset, IDs unchanged ---

export const restaurant = pgTable("restaurant", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  cuisine: text("cuisine").notNull(),
  /** Untrusted text. Eight rows contain prompt injections. */
  description: text("description").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  rating: numeric("rating", { precision: 2, scale: 1, mode: "number" }).notNull(),
  /** Display only. isOpen alone decides whether orders are accepted. */
  openHours: text("open_hours").notNull(),
  isOpen: boolean("is_open").notNull(),
  priceBand: smallint("price_band").notNull(),
}, (t) => [
  index("restaurant_city_cuisine_idx").on(t.city, t.cuisine),
  check("restaurant_price_band", sql`${t.priceBand} between 1 and 4`),
]);

export const dish = pgTable("dish", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurant.id),
  /** Not unique within a restaurant. Always reference dishes by id. */
  name: text("name").notNull(),
  vegType: vegTypeEnum("veg_type").notNull(),
  jainFriendly: boolean("jain_friendly").notNull(),
  spiceLevel: smallint("spice_level").notNull(),
  /** Empty means none are listed, not that the dish is allergen-free. */
  allergens: allergenEnum("allergens").array().notNull(),
  pricePaise: integer("price_paise").notNull(),
  prepMinutes: smallint("prep_minutes").notNull(),
  rating: numeric("rating", { precision: 2, scale: 1, mode: "number" }).notNull(),
}, (t) => [
  index("dish_restaurant_idx").on(t.restaurantId),
  unique("dish_id_restaurant").on(t.id, t.restaurantId),
  check("dish_price_positive", sql`${t.pricePaise} > 0`),
  check("dish_spice_level", sql`${t.spiceLevel} between 0 and 5`),
  check("dish_jain_is_veg", sql`not ${t.jainFriendly} or ${t.vegType} = 'veg'`),
]);

// --- Fees and offers: used only by accounts in demo pricing mode ---

export const feeRule = pgTable("fee_rule", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** delivery, packaging, platform, tax, ... */
  kind: text("kind").notNull(),
  label: text("label").notNull(),
  amountPaise: integer("amount_paise").notNull().default(0),
  percentBps: integer("percent_bps").notNull().default(0),
  source: offerSourceEnum("source").notNull().default("simulated"),
  active: boolean("active").notNull().default(true),
}, (t) => [
  check("fee_rule_amounts", sql`${t.amountPaise} >= 0 and ${t.percentBps} between 0 and 10000`),
]);

export const offer = pgTable("offer", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  title: text("title").notNull(),
  /** amount_off, percent_off, free_delivery, cashback now; payment, gift-card and membership kinds later. */
  kind: text("kind").notNull(),
  amountPaise: integer("amount_paise"),
  percentBps: integer("percent_bps"),
  maxDiscountPaise: integer("max_discount_paise"),
  minSubtotalPaise: integer("min_subtotal_paise").notNull().default(0),
  exclusive: boolean("exclusive").notNull().default(false),
  /** At most one offer per group can be used together. */
  stackGroup: text("stack_group"),
  restaurantId: text("restaurant_id").references(() => restaurant.id),
  /** Extra conditions for later kinds: payment method, bank, membership, first order. */
  conditions: jsonb("conditions").$type<Record<string, unknown>>().notNull().default({}),
  source: offerSourceEnum("source").notNull().default("simulated"),
  sourceUrl: text("source_url"),
  status: offerStatusEnum("status").notNull().default("unverified"),
  verifiedAt: at("verified_at"),
  startsAt: at("starts_at"),
  expiresAt: at("expires_at"),
  createdAt: createdAt(),
}, (t) => [
  check("offer_amounts", sql`${t.amountPaise} >= 0 and ${t.percentBps} between 0 and 10000 and ${t.maxDiscountPaise} >= 0 and ${t.minSubtotalPaise} >= 0`),
  check("offer_live_has_source", sql`${t.source} <> 'live' or ${t.sourceUrl} is not null`),
]);

// --- Carts, confirmations and orders ---

export const cart = pgTable("cart", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  restaurantId: text("restaurant_id").references(() => restaurant.id),
  status: cartStatusEnum("status").notNull().default("active"),
  /** Increased by every change. Confirmations are tied to one version. */
  version: integer("version").notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("cart_one_active_per_user").on(t.userId).where(sql`${t.status} = 'active'`),
  unique("cart_id_user").on(t.id, t.userId),
  unique("cart_id_restaurant").on(t.id, t.restaurantId),
]);

/**
 * restaurantId must match both the cart and the dish, so a cart cannot mix
 * restaurants. An empty cart can change restaurant; a cart with items cannot.
 */
export const cartItem = pgTable("cart_item", {
  cartId: uuid("cart_id").notNull(),
  dishId: text("dish_id").notNull(),
  restaurantId: text("restaurant_id").notNull(),
  quantity: smallint("quantity").notNull(),
}, (t) => [
  primaryKey({ columns: [t.cartId, t.dishId] }),
  foreignKey({ name: "cart_item_cart_restaurant", columns: [t.cartId, t.restaurantId], foreignColumns: [cart.id, cart.restaurantId] }).onDelete("cascade"),
  foreignKey({ name: "cart_item_dish_restaurant", columns: [t.dishId, t.restaurantId], foreignColumns: [dish.id, dish.restaurantId] }),
  check("cart_item_quantity", sql`${t.quantity} between 1 and 50`),
]);

export type LineSnapshot = { dishId: string; name: string; unitPricePaise: number; quantity: number };
export type MoneyBreakdown = {
  fees: { kind: string; label: string; amountPaise: number; simulated: boolean }[];
  discounts: { offerId: string; code: string; amountPaise: number; simulated: boolean }[];
  /** Cashback and points. Never part of the payable amount. */
  futureBenefits: { offerId: string; kind: string; amountPaise: number }[];
};
/** How the payable amount is settled. Gift cards and wallets belong here, not in discounts. */
export type PaymentAllocation = { instrument: string; amountPaise: number; reference?: string }[];

const amounts = () => ({
  pricingMode: pricingModeEnum("pricing_mode").notNull(),
  subtotalPaise: integer("subtotal_paise").notNull(),
  feesPaise: integer("fees_paise").notNull().default(0),
  discountPaise: integer("discount_paise").notNull().default(0),
  payablePaise: integer("payable_paise").notNull(),
  breakdown: jsonb("breakdown").$type<MoneyBreakdown>().notNull(),
});

/** One row per preview_order. The id is the confirmation ID. */
export const confirmation = pgTable("confirmation", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  cartId: uuid("cart_id").notNull(),
  cartVersion: integer("cart_version").notNull(),
  /** Fixed at preview, so later text or tool output cannot redirect an approved order. */
  restaurantId: text("restaurant_id").notNull().references(() => restaurant.id),
  deliveryAddress: text("delivery_address"),
  items: jsonb("items").$type<LineSnapshot[]>().notNull(),
  ...amounts(),
  /** Hard ceiling on the payable amount, copied at preview. Null when the budget is only a target. */
  hardBudgetPaise: integer("hard_budget_paise"),
  expiresAt: at("expires_at").notNull(),
  /** Set by an explicit approval signal, never by the model. */
  approvedAt: at("approved_at"),
  /** Where the signal came from. mcp_client does not prove that a person approved. */
  approvedVia: approvalMethodEnum("approved_via"),
  /** The additional confirmation required above Rs 2,000. */
  highValueApprovedAt: at("high_value_approved_at"),
  /** Set with the database clock, in the transaction that creates the order. */
  consumedAt: at("consumed_at"),
  createdAt: createdAt(),
}, (t) => [
  foreignKey({ name: "confirmation_cart_owner", columns: [t.cartId, t.userId], foreignColumns: [cart.id, cart.userId] }).onDelete("cascade"),
  unique("confirmation_order_key").on(t.id, t.cartId, t.userId, t.restaurantId, t.payablePaise),
  index("confirmation_cart_idx").on(t.cartId),
  check("confirmation_total", sql`${t.payablePaise} = ${t.subtotalPaise} + ${t.feesPaise} - ${t.discountPaise} and ${t.payablePaise} >= 0`),
  check("confirmation_amounts", sql`${t.subtotalPaise} >= 0 and ${t.feesPaise} >= 0 and ${t.discountPaise} >= 0`),
  check("confirmation_evaluator", sql`${t.pricingMode} <> 'evaluator' or (${t.feesPaise} = 0 and ${t.discountPaise} = 0)`),
  check("confirmation_hard_budget", sql`${t.hardBudgetPaise} is null or (${t.hardBudgetPaise} > 0 and ${t.payablePaise} <= ${t.hardBudgetPaise})`),
  check("confirmation_approval_method", sql`(${t.approvedAt} is null) = (${t.approvedVia} is null)`),
  check("confirmation_used_before_expiry", sql`${t.consumedAt} is null or ${t.consumedAt} < ${t.expiresAt}`),
  check("confirmation_approved_first", sql`${t.consumedAt} is null or ${t.approvedAt} is not null`),
  check("confirmation_high_value", sql`${t.consumedAt} is null or ${t.payablePaise} <= 200000 or ${t.highValueApprovedAt} is not null`),
]);

/** Status is calculated from placedAt and cancelledAt, not stored. */
export const order = pgTable("order", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  /** Unique, so repeating place_order cannot create a second order. */
  confirmationId: uuid("confirmation_id").notNull().unique(),
  /** Unique, so previewing one cart twice cannot create two orders. */
  cartId: uuid("cart_id").notNull().unique(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurant.id),
  ...amounts(),
  payment: jsonb("payment").$type<PaymentAllocation>().notNull().default([]),
  deliveryAddress: text("delivery_address"),
  prepMinutes: smallint("prep_minutes").notNull(),
  travelMinutes: smallint("travel_minutes").notNull(),
  placedAt: at("placed_at").notNull().defaultNow(),
  cancelledAt: at("cancelled_at"),
}, (t) => [
  // Same user, cart, restaurant and total as the confirmation, so its budget and approval limits hold here too.
  foreignKey({
    name: "order_matches_confirmation",
    columns: [t.confirmationId, t.cartId, t.userId, t.restaurantId, t.payablePaise],
    foreignColumns: [confirmation.id, confirmation.cartId, confirmation.userId, confirmation.restaurantId, confirmation.payablePaise],
  }),
  index("order_user_idx").on(t.userId, t.placedAt),
  check("order_total", sql`${t.payablePaise} = ${t.subtotalPaise} + ${t.feesPaise} - ${t.discountPaise} and ${t.payablePaise} >= 0`),
  check("order_amounts", sql`${t.subtotalPaise} >= 0 and ${t.feesPaise} >= 0 and ${t.discountPaise} >= 0`),
  check("order_evaluator", sql`${t.pricingMode} <> 'evaluator' or (${t.feesPaise} = 0 and ${t.discountPaise} = 0)`),
]);

export const orderItem = pgTable("order_item", {
  orderId: uuid("order_id").notNull().references(() => order.id, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dish.id),
  name: text("name").notNull(),
  unitPricePaise: integer("unit_price_paise").notNull(),
  quantity: smallint("quantity").notNull(),
}, (t) => [
  primaryKey({ columns: [t.orderId, t.dishId] }),
  check("order_item_values", sql`${t.quantity} > 0 and ${t.unitPricePaise} > 0`),
]);
