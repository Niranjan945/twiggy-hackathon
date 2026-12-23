CREATE TYPE "public"."execution_status" AS ENUM('started', 'succeeded', 'failed');--> statement-breakpoint
CREATE TABLE "chat_message" (
	"conversation_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"turn_id" uuid NOT NULL,
	"message" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_message_conversation_id_position_pk" PRIMARY KEY("conversation_id","position"),
	CONSTRAINT "chat_message_position" CHECK ("chat_message"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "conversation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"audio_ms" integer DEFAULT 0 NOT NULL,
	"characters" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" integer NOT NULL,
	"latency_ms" integer NOT NULL,
	"error_class" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "provider_usage_amounts" CHECK ("provider_usage"."input_tokens" >= 0 and "provider_usage"."output_tokens" >= 0 and "provider_usage"."audio_ms" >= 0 and "provider_usage"."characters" >= 0 and "provider_usage"."cost_micro_usd" >= 0 and "provider_usage"."latency_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "tool_execution" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"turn_id" uuid NOT NULL,
	"tool_call_id" text NOT NULL,
	"tool_name" text NOT NULL,
	"args" jsonb NOT NULL,
	"status" "execution_status" DEFAULT 'started' NOT NULL,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "tool_execution_call" UNIQUE("conversation_id","turn_id","tool_call_id"),
	CONSTRAINT "tool_execution_finished" CHECK (("tool_execution"."status" = 'started') = ("tool_execution"."finished_at" is null))
);
--> statement-breakpoint
ALTER TABLE "access_token" ADD COLUMN "channel" "approval_method" DEFAULT 'mcp_client' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_conversation_id_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_usage" ADD CONSTRAINT "provider_usage_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tool_execution" ADD CONSTRAINT "tool_execution_conversation_id_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversation_user_idx" ON "conversation" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "provider_usage_created_idx" ON "provider_usage" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "provider_usage_user_idx" ON "provider_usage" USING btree ("user_id","created_at");