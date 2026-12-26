CREATE TABLE "group_member" (
	"group_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_member_group_id_user_id_pk" PRIMARY KEY("group_id","user_id"),
	CONSTRAINT "group_member_name" CHECK (length("group_member"."name") between 1 and 40)
);
--> statement-breakpoint
CREATE TABLE "group_order" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"host_id" text NOT NULL,
	"restaurant_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_order_code_unique" UNIQUE("code"),
	CONSTRAINT "group_order_id_restaurant" UNIQUE("id","restaurant_id")
);
--> statement-breakpoint
CREATE TABLE "group_pick" (
	"group_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"dish_id" text NOT NULL,
	"restaurant_id" text NOT NULL,
	"quantity" smallint NOT NULL,
	CONSTRAINT "group_pick_group_id_user_id_dish_id_pk" PRIMARY KEY("group_id","user_id","dish_id"),
	CONSTRAINT "group_pick_quantity" CHECK ("group_pick"."quantity" between 1 and 50)
);
--> statement-breakpoint
ALTER TABLE "group_member" ADD CONSTRAINT "group_member_group_id_group_order_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group_order"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_member" ADD CONSTRAINT "group_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_order" ADD CONSTRAINT "group_order_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_order" ADD CONSTRAINT "group_order_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_pick" ADD CONSTRAINT "group_pick_member" FOREIGN KEY ("group_id","user_id") REFERENCES "public"."group_member"("group_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_pick" ADD CONSTRAINT "group_pick_restaurant" FOREIGN KEY ("group_id","restaurant_id") REFERENCES "public"."group_order"("id","restaurant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_pick" ADD CONSTRAINT "group_pick_dish_restaurant" FOREIGN KEY ("dish_id","restaurant_id") REFERENCES "public"."dish"("id","restaurant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "group_order_one_open_per_host" ON "group_order" USING btree ("host_id") WHERE "group_order"."closed_at" is null;