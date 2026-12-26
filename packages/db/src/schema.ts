import { ALLERGENS, DIETS, VEG_TYPES } from "@twiggy/core/policy";
import { FEE_KINDS, MAX_PAISE, OFFER_KINDS } from "@twiggy/core/pricing";
import { sql, type AnyColumn } from "drizzle-orm";
import {
  boolean, check, doublePrecision, foreignKey, index, integer, jsonb, numeric,
  pgEnum, pgTable, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at("created_at").notNull().defaultNow();
const updatedAt = () => at("updated_at").notNull().defaultNow();
/** True for NULL too, so required columns also need notNull or an explicit check. */
const paiseBetween = (column: AnyColumn, min: 0 | 1) => sql`${column} between ${sql.raw(`${min} and ${MAX_PAISE}`)}`;

export const dietEnum = pgEnum("diet", DIETS);
export const vegTypeEnum = pgEnum("veg_type", VEG_TYPES);
export const allergenEnum = pgEnum("allergen", ALLERGENS);
export const accountKindEnum = pgEnum("account_kind", ["standard", "evaluator"]);
export const pricingModeEnum = pgEnum("pricing_mode", ["evaluator", "demo"]);
export const cartStatusEnum = pgEnum("cart_status", ["active", "ordered"]);
export const feeKindEnum = pgEnum("fee_kind", FEE_KINDS);
export const offerKindEnum = pgEnum("offer_kind", OFFER_KINDS);
export const approvalMethodEnum = pgEnum("approval_method", ["web", "mcp_client"]);
export const executionStatusEnum = pgEnum("execution_status", ["started", "succeeded", "failed"]);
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
  check("profile_budget", paiseBetween(t.defaultBudgetPaise, 1)),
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
  check("dish_price", paiseBetween(t.pricePaise, 1)),
  check("dish_spice_level", sql`${t.spiceLevel} between 0 and 5`),
  check("dish_jain_is_veg", sql`not ${t.jainFriendly} or ${t.vegType} = 'veg'`),
]);

// --- Fees and offers: used only by accounts in demo pricing mode ---

export const feeRule = pgTable("fee_rule", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: feeKindEnum("kind").notNull(),
  label: text("label").notNull(),
  /** Fixed amounts only: the calculator does not support percentage fees (TD-30). */
  amountPaise: integer("amount_paise").notNull(),
  source: offerSourceEnum("source").notNull().default("simulated"),
  active: boolean("active").notNull().default(true),
}, (t) => [
  check("fee_rule_amount", paiseBetween(t.amountPaise, 0)),
]);

export const offer = pgTable("offer", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  title: text("title").notNull(),
  /** Kinds the calculator supports. Payment, gift-card and membership kinds come later. */
  kind: offerKindEnum("kind").notNull(),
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
  // A check passes when its result is NULL, so "is null" and "is not null" are spelled out.
  check("offer_fields", sql`case ${t.kind}
    when 'percent_off' then ${t.percentBps} is not null and ${t.amountPaise} is null
    when 'free_delivery' then ${t.percentBps} is null and ${t.amountPaise} is null and ${t.maxDiscountPaise} is null
    else ${t.amountPaise} is not null and ${t.percentBps} is null and ${t.maxDiscountPaise} is null
  end`),
  check("offer_amounts", sql`${paiseBetween(t.amountPaise, 1)} and ${t.percentBps} between 1 and 10000 and ${paiseBetween(t.maxDiscountPaise, 1)} and ${paiseBetween(t.minSubtotalPaise, 0)}`),
  check("offer_dates", sql`${t.startsAt} < ${t.expiresAt}`),
  check("offer_live_has_source", sql`${t.source} <> 'live' or ${t.sourceUrl} is not null`),
]);

// --- Carts, confirmations and orders ---

export const cart = pgTable("cart", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  restaurantId: text("restaurant_id").references(() => restaurant.id),
  status: cartStatusEnum("status").notNull().default("active"),
  /** Increased by changeCart on every change. Confirmations are tied to one version. */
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

const amountChecks = (table: string, t: Record<"pricingMode" | "subtotalPaise" | "feesPaise" | "discountPaise" | "payablePaise", AnyColumn>) => [
  // bigint, so out-of-range input fails a named check instead of overflowing.
  check(`${table}_total`, sql`${t.payablePaise} = ${t.subtotalPaise}::bigint + ${t.feesPaise} - ${t.discountPaise}`),
  check(`${table}_amounts`, sql`${paiseBetween(t.subtotalPaise, 0)} and ${paiseBetween(t.feesPaise, 0)} and ${paiseBetween(t.discountPaise, 0)} and ${paiseBetween(t.payablePaise, 0)}`),
  check(`${table}_evaluator`, sql`${t.pricingMode} <> 'evaluator' or (${t.feesPaise} = 0 and ${t.discountPaise} = 0)`),
];

/** One day. Far above any real delivery, and only there to catch bad input. */
export const MAX_TRAVEL_MINUTES = 1_440;

/** Orders above Rs 2,000 need the additional approval. */
export const HIGH_VALUE_PAISE = 200_000;

/**
 * One row per preview_order. The id is the confirmation ID. Once used, a trigger
 * rejects every change (drizzle/0001_order_integrity.sql).
 */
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
  /** Set only by placeOrder, with the database clock, in the transaction that creates the order. */
  consumedAt: at("consumed_at"),
  createdAt: createdAt(),
}, (t) => [
  foreignKey({ name: "confirmation_cart_owner", columns: [t.cartId, t.userId], foreignColumns: [cart.id, cart.userId] }).onDelete("cascade"),
  unique("confirmation_order_key").on(
    t.id, t.userId, t.cartId, t.cartVersion, t.restaurantId, t.pricingMode,
    t.subtotalPaise, t.feesPaise, t.discountPaise, t.payablePaise, t.consumedAt,
  ),
  index("confirmation_cart_idx").on(t.cartId),
  ...amountChecks("confirmation", t),
  // Has items, each valid and listed once, that add up to the subtotal. The function is in drizzle/0002_snapshot_totals.sql.
  check("confirmation_items_priced", sql`snapshot_is_priced(${t.items}, ${t.subtotalPaise})`),
  check("confirmation_hard_budget", sql`${t.hardBudgetPaise} is null or (${paiseBetween(t.hardBudgetPaise, 1)} and ${t.payablePaise} <= ${t.hardBudgetPaise})`),
  check("confirmation_approval_method", sql`(${t.approvedAt} is null) = (${t.approvedVia} is null)`),
  check("confirmation_used_before_expiry", sql`${t.consumedAt} is null or ${t.consumedAt} < ${t.expiresAt}`),
  check("confirmation_approved_first", sql`${t.consumedAt} is null or (${t.approvedAt} is not null and ${t.approvedAt} <= ${t.consumedAt})`),
  check("confirmation_high_value", sql`${t.consumedAt} is null or ${t.payablePaise} <= ${sql.raw(String(HIGH_VALUE_PAISE))} or (${t.highValueApprovedAt} is not null and ${t.highValueApprovedAt} <= ${t.consumedAt})`),
]);

/**
 * Status is calculated from placedAt and cancelledAt, not stored. Triggers in
 * drizzle/0001_order_integrity.sql keep the items, address and breakdown equal to
 * the approved snapshot, so insert an order and its items in one transaction.
 */
export const order = pgTable("order", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Orders are kept: the database refuses to delete a user who has any. See deactivateAccount. */
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "restrict" }),
  /** Unique, so repeating place_order cannot create a second order. */
  confirmationId: uuid("confirmation_id").notNull().unique(),
  /** Unique, so previewing one cart twice cannot create two orders. */
  cartId: uuid("cart_id").notNull().unique(),
  cartVersion: integer("cart_version").notNull(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurant.id),
  ...amounts(),
  payment: jsonb("payment").$type<PaymentAllocation>().notNull().default([]),
  deliveryAddress: text("delivery_address"),
  prepMinutes: smallint("prep_minutes").notNull(),
  travelMinutes: smallint("travel_minutes").notNull(),
  /** Always the confirmation's consumedAt, so an order cannot exist without a used confirmation. */
  placedAt: at("placed_at").notNull(),
  cancelledAt: at("cancelled_at"),
}, (t) => [
  // The order repeats what was approved, so the confirmation's approval, expiry and budget checks hold here too.
  foreignKey({
    name: "order_matches_confirmation",
    columns: [
      t.confirmationId, t.userId, t.cartId, t.cartVersion, t.restaurantId, t.pricingMode,
      t.subtotalPaise, t.feesPaise, t.discountPaise, t.payablePaise, t.placedAt,
    ],
    foreignColumns: [
      confirmation.id, confirmation.userId, confirmation.cartId, confirmation.cartVersion, confirmation.restaurantId, confirmation.pricingMode,
      confirmation.subtotalPaise, confirmation.feesPaise, confirmation.discountPaise, confirmation.payablePaise, confirmation.consumedAt,
    ],
  }),
  unique("order_id_restaurant").on(t.id, t.restaurantId),
  index("order_user_idx").on(t.userId, t.placedAt),
  ...amountChecks("order", t),
  check("order_travel_minutes", sql`${t.travelMinutes} between 0 and ${sql.raw(String(MAX_TRAVEL_MINUTES))}`),
]);

/** restaurantId must match both the order and the dish, as in cart_item. */
export const orderItem = pgTable("order_item", {
  orderId: uuid("order_id").notNull(),
  dishId: text("dish_id").notNull(),
  restaurantId: text("restaurant_id").notNull(),
  name: text("name").notNull(),
  unitPricePaise: integer("unit_price_paise").notNull(),
  quantity: smallint("quantity").notNull(),
}, (t) => [
  primaryKey({ columns: [t.orderId, t.dishId] }),
  foreignKey({ name: "order_item_order_restaurant", columns: [t.orderId, t.restaurantId], foreignColumns: [order.id, order.restaurantId] }).onDelete("cascade"),
  foreignKey({ name: "order_item_dish_restaurant", columns: [t.dishId, t.restaurantId], foreignColumns: [dish.id, dish.restaurantId] }),
  check("order_item_values", sql`${t.quantity} between 1 and 50 and ${paiseBetween(t.unitPricePaise, 1)}`),
]);

// --- Group orders: friends add dishes through a shared link (TD-70) ---

export const groupOrder = pgTable("group_order", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** The secret part of the shared link. */
  code: text("code").notNull().unique(),
  hostId: text("host_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").notNull().references(() => restaurant.id),
  expiresAt: at("expires_at").notNull(),
  /** Set when the host puts everything into their cart, or starts another group. */
  closedAt: at("closed_at"),
  createdAt: createdAt(),
}, (t) => [
  unique("group_order_id_restaurant").on(t.id, t.restaurantId),
  uniqueIndex("group_order_one_open_per_host").on(t.hostId).where(sql`${t.closedAt} is null`),
]);

export const groupMember = pgTable("group_member", {
  groupId: uuid("group_id").notNull().references(() => groupOrder.id, { onDelete: "cascade" }),
  userId: userId(),
  /** What the person calls themselves here. Shown only to the group, never sent to an AI. */
  name: text("name").notNull(),
  joinedAt: at("joined_at").notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.groupId, t.userId] }),
  check("group_member_name", sql`length(${t.name}) between 1 and 40`),
]);

/** restaurantId must match both the group and the dish, as in cart_item. */
export const groupPick = pgTable("group_pick", {
  groupId: uuid("group_id").notNull(),
  userId: text("user_id").notNull(),
  dishId: text("dish_id").notNull(),
  restaurantId: text("restaurant_id").notNull(),
  quantity: smallint("quantity").notNull(),
}, (t) => [
  primaryKey({ columns: [t.groupId, t.userId, t.dishId] }),
  foreignKey({ name: "group_pick_member", columns: [t.groupId, t.userId], foreignColumns: [groupMember.groupId, groupMember.userId] }).onDelete("cascade"),
  foreignKey({ name: "group_pick_restaurant", columns: [t.groupId, t.restaurantId], foreignColumns: [groupOrder.id, groupOrder.restaurantId] }).onDelete("cascade"),
  foreignKey({ name: "group_pick_dish_restaurant", columns: [t.dishId, t.restaurantId], foreignColumns: [dish.id, dish.restaurantId] }),
  check("group_pick_quantity", sql`${t.quantity} between 1 and 50`),
]);

// --- Web agent: conversations, tool calls and spending (TD-12, TD-14, TD-39) ---

export const conversation = pgTable("conversation", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  createdAt: createdAt(),
}, (t) => [
  index("conversation_user_idx").on(t.userId, t.createdAt),
]);

/** One AI SDK ModelMessage per row, so any provider can continue the conversation. */
export const chatMessage = pgTable("chat_message", {
  conversationId: uuid("conversation_id").notNull().references(() => conversation.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  turnId: uuid("turn_id").notNull(),
  message: jsonb("message").$type<Record<string, unknown>>().notNull(),
  createdAt: createdAt(),
}, (t) => [
  primaryKey({ columns: [t.conversationId, t.position] }),
  check("chat_message_position", sql`${t.position} >= 0`),
]);

/** Written before a changing tool runs. A row left as "started" is checked against the cart or order, never run again. */
export const toolExecution = pgTable("tool_execution", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull().references(() => conversation.id, { onDelete: "cascade" }),
  turnId: uuid("turn_id").notNull(),
  toolCallId: text("tool_call_id").notNull(),
  toolName: text("tool_name").notNull(),
  args: jsonb("args").$type<Record<string, unknown>>().notNull(),
  status: executionStatusEnum("status").notNull().default("started"),
  result: jsonb("result").$type<Record<string, unknown>>(),
  createdAt: createdAt(),
  finishedAt: at("finished_at"),
}, (t) => [
  /** The idempotency key: one execution per tool call. */
  unique("tool_execution_call").on(t.conversationId, t.turnId, t.toolCallId),
  check("tool_execution_finished", sql`(${t.status} = 'started') = (${t.finishedAt} is null)`),
]);

/** One row per paid provider call, successful or not. The spending caps add these up. */
export const providerUsage = pgTable("provider_usage", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Kept without the user, so deleting an account cannot reset the global cap. */
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  /** Speech: milliseconds heard or characters spoken. */
  audioMs: integer("audio_ms").notNull().default(0),
  characters: integer("characters").notNull().default(0),
  /** Millionths of a US dollar. */
  costMicroUsd: integer("cost_micro_usd").notNull(),
  latencyMs: integer("latency_ms").notNull(),
  errorClass: text("error_class"),
  createdAt: createdAt(),
}, (t) => [
  index("provider_usage_created_idx").on(t.createdAt),
  index("provider_usage_user_idx").on(t.userId, t.createdAt),
  check("provider_usage_amounts", sql`${t.inputTokens} >= 0 and ${t.outputTokens} >= 0 and ${t.audioMs} >= 0 and ${t.characters} >= 0 and ${t.costMicroUsd} >= 0 and ${t.latencyMs} >= 0`),
]);
