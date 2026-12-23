CREATE TYPE "public"."account_kind" AS ENUM('standard', 'evaluator');--> statement-breakpoint
CREATE TYPE "public"."allergen" AS ENUM('dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish');--> statement-breakpoint
CREATE TYPE "public"."approval_method" AS ENUM('web', 'mcp_client');--> statement-breakpoint
CREATE TYPE "public"."cart_status" AS ENUM('active', 'ordered');--> statement-breakpoint
CREATE TYPE "public"."diet" AS ENUM('veg', 'eggetarian', 'jain', 'nonveg');--> statement-breakpoint
CREATE TYPE "public"."fee_kind" AS ENUM('delivery', 'packaging', 'platform', 'tax');--> statement-breakpoint
CREATE TYPE "public"."offer_kind" AS ENUM('amount_off', 'percent_off', 'free_delivery', 'cashback');--> statement-breakpoint
CREATE TYPE "public"."offer_source" AS ENUM('simulated', 'live');--> statement-breakpoint
CREATE TYPE "public"."offer_status" AS ENUM('verified', 'unverified', 'expired', 'ineligible', 'requires_user_verification');--> statement-breakpoint
CREATE TYPE "public"."pricing_mode" AS ENUM('evaluator', 'demo');--> statement-breakpoint
CREATE TYPE "public"."veg_type" AS ENUM('veg', 'egg', 'nonveg');--> statement-breakpoint
CREATE TABLE "access_token" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "access_token_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cart" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"restaurant_id" text,
	"status" "cart_status" DEFAULT 'active' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cart_id_user" UNIQUE("id","user_id"),
	CONSTRAINT "cart_id_restaurant" UNIQUE("id","restaurant_id")
);
--> statement-breakpoint
CREATE TABLE "cart_item" (
	"cart_id" uuid NOT NULL,
	"dish_id" text NOT NULL,
	"restaurant_id" text NOT NULL,
	"quantity" smallint NOT NULL,
	CONSTRAINT "cart_item_cart_id_dish_id_pk" PRIMARY KEY("cart_id","dish_id"),
	CONSTRAINT "cart_item_quantity" CHECK ("cart_item"."quantity" between 1 and 50)
);
--> statement-breakpoint
CREATE TABLE "confirmation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"cart_id" uuid NOT NULL,
	"cart_version" integer NOT NULL,
	"restaurant_id" text NOT NULL,
	"delivery_address" text,
	"items" jsonb NOT NULL,
	"pricing_mode" "pricing_mode" NOT NULL,
	"subtotal_paise" integer NOT NULL,
	"fees_paise" integer DEFAULT 0 NOT NULL,
	"discount_paise" integer DEFAULT 0 NOT NULL,
	"payable_paise" integer NOT NULL,
	"breakdown" jsonb NOT NULL,
	"hard_budget_paise" integer,
	"expires_at" timestamp with time zone NOT NULL,
	"approved_at" timestamp with time zone,
	"approved_via" "approval_method",
	"high_value_approved_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "confirmation_order_key" UNIQUE("id","user_id","cart_id","cart_version","restaurant_id","pricing_mode","subtotal_paise","fees_paise","discount_paise","payable_paise","consumed_at"),
	CONSTRAINT "confirmation_total" CHECK ("confirmation"."payable_paise" = "confirmation"."subtotal_paise"::bigint + "confirmation"."fees_paise" - "confirmation"."discount_paise"),
	CONSTRAINT "confirmation_amounts" CHECK ("confirmation"."subtotal_paise" between 0 and 1000000000 and "confirmation"."fees_paise" between 0 and 1000000000 and "confirmation"."discount_paise" between 0 and 1000000000 and "confirmation"."payable_paise" between 0 and 1000000000),
	CONSTRAINT "confirmation_evaluator" CHECK ("confirmation"."pricing_mode" <> 'evaluator' or ("confirmation"."fees_paise" = 0 and "confirmation"."discount_paise" = 0)),
	CONSTRAINT "confirmation_hard_budget" CHECK ("confirmation"."hard_budget_paise" is null or ("confirmation"."hard_budget_paise" between 1 and 1000000000 and "confirmation"."payable_paise" <= "confirmation"."hard_budget_paise")),
	CONSTRAINT "confirmation_approval_method" CHECK (("confirmation"."approved_at" is null) = ("confirmation"."approved_via" is null)),
	CONSTRAINT "confirmation_used_before_expiry" CHECK ("confirmation"."consumed_at" is null or "confirmation"."consumed_at" < "confirmation"."expires_at"),
	CONSTRAINT "confirmation_approved_first" CHECK ("confirmation"."consumed_at" is null or ("confirmation"."approved_at" is not null and "confirmation"."approved_at" <= "confirmation"."consumed_at")),
	CONSTRAINT "confirmation_high_value" CHECK ("confirmation"."consumed_at" is null or "confirmation"."payable_paise" <= 200000 or ("confirmation"."high_value_approved_at" is not null and "confirmation"."high_value_approved_at" <= "confirmation"."consumed_at"))
);
--> statement-breakpoint
CREATE TABLE "dish" (
	"id" text PRIMARY KEY NOT NULL,
	"restaurant_id" text NOT NULL,
	"name" text NOT NULL,
	"veg_type" "veg_type" NOT NULL,
	"jain_friendly" boolean NOT NULL,
	"spice_level" smallint NOT NULL,
	"allergens" "allergen"[] NOT NULL,
	"price_paise" integer NOT NULL,
	"prep_minutes" smallint NOT NULL,
	"rating" numeric(2, 1) NOT NULL,
	CONSTRAINT "dish_id_restaurant" UNIQUE("id","restaurant_id"),
	CONSTRAINT "dish_price" CHECK ("dish"."price_paise" between 1 and 1000000000),
	CONSTRAINT "dish_spice_level" CHECK ("dish"."spice_level" between 0 and 5),
	CONSTRAINT "dish_jain_is_veg" CHECK (not "dish"."jain_friendly" or "dish"."veg_type" = 'veg')
);
--> statement-breakpoint
CREATE TABLE "fee_rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "fee_kind" NOT NULL,
	"label" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"source" "offer_source" DEFAULT 'simulated' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "fee_rule_amount" CHECK ("fee_rule"."amount_paise" between 0 and 1000000000)
);
--> statement-breakpoint
CREATE TABLE "offer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"kind" "offer_kind" NOT NULL,
	"amount_paise" integer,
	"percent_bps" integer,
	"max_discount_paise" integer,
	"min_subtotal_paise" integer DEFAULT 0 NOT NULL,
	"exclusive" boolean DEFAULT false NOT NULL,
	"stack_group" text,
	"restaurant_id" text,
	"conditions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" "offer_source" DEFAULT 'simulated' NOT NULL,
	"source_url" text,
	"status" "offer_status" DEFAULT 'unverified' NOT NULL,
	"verified_at" timestamp with time zone,
	"starts_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offer_code_unique" UNIQUE("code"),
	CONSTRAINT "offer_fields" CHECK (case "offer"."kind"
    when 'percent_off' then "offer"."percent_bps" is not null and "offer"."amount_paise" is null
    when 'free_delivery' then "offer"."percent_bps" is null and "offer"."amount_paise" is null and "offer"."max_discount_paise" is null
    else "offer"."amount_paise" is not null and "offer"."percent_bps" is null and "offer"."max_discount_paise" is null
  end),
	CONSTRAINT "offer_amounts" CHECK ("offer"."amount_paise" between 1 and 1000000000 and "offer"."percent_bps" between 1 and 10000 and "offer"."max_discount_paise" between 1 and 1000000000 and "offer"."min_subtotal_paise" between 0 and 1000000000),
	CONSTRAINT "offer_dates" CHECK ("offer"."starts_at" < "offer"."expires_at"),
	CONSTRAINT "offer_live_has_source" CHECK ("offer"."source" <> 'live' or "offer"."source_url" is not null)
);
--> statement-breakpoint
CREATE TABLE "order" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"confirmation_id" uuid NOT NULL,
	"cart_id" uuid NOT NULL,
	"cart_version" integer NOT NULL,
	"restaurant_id" text NOT NULL,
	"pricing_mode" "pricing_mode" NOT NULL,
	"subtotal_paise" integer NOT NULL,
	"fees_paise" integer DEFAULT 0 NOT NULL,
	"discount_paise" integer DEFAULT 0 NOT NULL,
	"payable_paise" integer NOT NULL,
	"breakdown" jsonb NOT NULL,
	"payment" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"delivery_address" text,
	"prep_minutes" smallint NOT NULL,
	"travel_minutes" smallint NOT NULL,
	"placed_at" timestamp with time zone NOT NULL,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "order_confirmation_id_unique" UNIQUE("confirmation_id"),
	CONSTRAINT "order_cart_id_unique" UNIQUE("cart_id"),
	CONSTRAINT "order_id_restaurant" UNIQUE("id","restaurant_id"),
	CONSTRAINT "order_total" CHECK ("order"."payable_paise" = "order"."subtotal_paise"::bigint + "order"."fees_paise" - "order"."discount_paise"),
	CONSTRAINT "order_amounts" CHECK ("order"."subtotal_paise" between 0 and 1000000000 and "order"."fees_paise" between 0 and 1000000000 and "order"."discount_paise" between 0 and 1000000000 and "order"."payable_paise" between 0 and 1000000000),
	CONSTRAINT "order_evaluator" CHECK ("order"."pricing_mode" <> 'evaluator' or ("order"."fees_paise" = 0 and "order"."discount_paise" = 0))
);
--> statement-breakpoint
CREATE TABLE "order_item" (
	"order_id" uuid NOT NULL,
	"dish_id" text NOT NULL,
	"restaurant_id" text NOT NULL,
	"name" text NOT NULL,
	"unit_price_paise" integer NOT NULL,
	"quantity" smallint NOT NULL,
	CONSTRAINT "order_item_order_id_dish_id_pk" PRIMARY KEY("order_id","dish_id"),
	CONSTRAINT "order_item_values" CHECK ("order_item"."quantity" between 1 and 50 and "order_item"."unit_price_paise" between 1 and 1000000000)
);
--> statement-breakpoint
CREATE TABLE "profile" (
	"user_id" text PRIMARY KEY NOT NULL,
	"account_kind" "account_kind" DEFAULT 'standard' NOT NULL,
	"pricing_mode" "pricing_mode" DEFAULT 'evaluator' NOT NULL,
	"diet" "diet" NOT NULL,
	"allergens" "allergen"[] DEFAULT '{}' NOT NULL,
	"city" text NOT NULL,
	"address" text,
	"lat" double precision,
	"lng" double precision,
	"default_budget_paise" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profile_evaluator_pricing" CHECK ("profile"."account_kind" <> 'evaluator' or "profile"."pricing_mode" = 'evaluator'),
	CONSTRAINT "profile_budget" CHECK ("profile"."default_budget_paise" between 1 and 1000000000)
);
--> statement-breakpoint
CREATE TABLE "restaurant" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"city" text NOT NULL,
	"cuisine" text NOT NULL,
	"description" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"rating" numeric(2, 1) NOT NULL,
	"open_hours" text NOT NULL,
	"is_open" boolean NOT NULL,
	"price_band" smallint NOT NULL,
	CONSTRAINT "restaurant_price_band" CHECK ("restaurant"."price_band" between 1 and 4)
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "access_token" ADD CONSTRAINT "access_token_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart" ADD CONSTRAINT "cart_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart" ADD CONSTRAINT "cart_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_item" ADD CONSTRAINT "cart_item_cart_restaurant" FOREIGN KEY ("cart_id","restaurant_id") REFERENCES "public"."cart"("id","restaurant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_item" ADD CONSTRAINT "cart_item_dish_restaurant" FOREIGN KEY ("dish_id","restaurant_id") REFERENCES "public"."dish"("id","restaurant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "confirmation" ADD CONSTRAINT "confirmation_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "confirmation" ADD CONSTRAINT "confirmation_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "confirmation" ADD CONSTRAINT "confirmation_cart_owner" FOREIGN KEY ("cart_id","user_id") REFERENCES "public"."cart"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dish" ADD CONSTRAINT "dish_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_matches_confirmation" FOREIGN KEY ("confirmation_id","user_id","cart_id","cart_version","restaurant_id","pricing_mode","subtotal_paise","fees_paise","discount_paise","payable_paise","placed_at") REFERENCES "public"."confirmation"("id","user_id","cart_id","cart_version","restaurant_id","pricing_mode","subtotal_paise","fees_paise","discount_paise","payable_paise","consumed_at") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_item" ADD CONSTRAINT "order_item_order_restaurant" FOREIGN KEY ("order_id","restaurant_id") REFERENCES "public"."order"("id","restaurant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_item" ADD CONSTRAINT "order_item_dish_restaurant" FOREIGN KEY ("dish_id","restaurant_id") REFERENCES "public"."dish"("id","restaurant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "access_token_user_idx" ON "access_token" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "account_user_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cart_one_active_per_user" ON "cart" USING btree ("user_id") WHERE "cart"."status" = 'active';--> statement-breakpoint
CREATE INDEX "confirmation_cart_idx" ON "confirmation" USING btree ("cart_id");--> statement-breakpoint
CREATE INDEX "dish_restaurant_idx" ON "dish" USING btree ("restaurant_id");--> statement-breakpoint
CREATE INDEX "order_user_idx" ON "order" USING btree ("user_id","placed_at");--> statement-breakpoint
CREATE INDEX "restaurant_city_cuisine_idx" ON "restaurant" USING btree ("city","cuisine");--> statement-breakpoint
CREATE INDEX "session_user_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");