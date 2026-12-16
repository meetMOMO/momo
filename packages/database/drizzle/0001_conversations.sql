CREATE TABLE "accounts" (
	"user_id" text PRIMARY KEY NOT NULL,
	"region" text DEFAULT 'unknown' NOT NULL,
	"timezone" text,
	"data_version" integer DEFAULT 1 NOT NULL,
	"memory_version" integer DEFAULT 0 NOT NULL,
	"memory" boolean DEFAULT false NOT NULL,
	"paused_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"source_no" integer DEFAULT 0 NOT NULL,
	"last_input" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "emotion_changes" (
	"turn_id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"version" integer NOT NULL,
	"rules" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "emotion_changes_user_id_version_unique" UNIQUE("user_id","version")
);
--> statement-breakpoint
ALTER TABLE "emotion_changes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"cursor" integer DEFAULT 0 NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "conversations_user_id_id_unique" UNIQUE("user_id","id")
);
--> statement-breakpoint
ALTER TABLE "conversations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "relations" (
	"user_id" text PRIMARY KEY NOT NULL,
	"character_id" text DEFAULT 'ember' NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"rules" text NOT NULL,
	"vad" jsonb NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "relations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "safety_cases" (
	"turn_id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"protocol" text NOT NULL,
	"region" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "safety_cases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "login_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "login_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"conversation_id" uuid NOT NULL,
	"client_message_id" uuid NOT NULL,
	"source_no" integer NOT NULL,
	"input" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"kind" text NOT NULL,
	"claim_no" integer DEFAULT 0 NOT NULL,
	"lease_until" timestamp with time zone,
	"data_version" integer NOT NULL,
	"memory_version" integer NOT NULL,
	"reply_id" uuid,
	"reply" text,
	"cursor" integer,
	"committed_at" timestamp with time zone,
	"persona" text,
	"policy" text,
	"used_keys" text[] DEFAULT '{}'::text[] NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "turns_reply_id_unique" UNIQUE("reply_id"),
	CONSTRAINT "turns_user_id_conversation_id_client_message_id_unique" UNIQUE("user_id","conversation_id","client_message_id"),
	CONSTRAINT "turns_user_id_source_no_unique" UNIQUE("user_id","source_no"),
	CONSTRAINT "turns_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "turns_conversation_id_cursor_unique" UNIQUE("conversation_id","cursor"),
	CONSTRAINT "valid_state" CHECK ("turns"."state" in ('queued','processing','paused','cancelled','committed','removed')),
	CONSTRAINT "valid_kind" CHECK ("turns"."kind" in ('normal','crisis','safe')),
	CONSTRAINT "committed_only" CHECK (("turns"."state" = 'committed' and "turns"."reply" is not null and "turns"."reply_id" is not null and "turns"."cursor" is not null and "turns"."committed_at" is not null) or ("turns"."state" <> 'committed' and "turns"."reply" is null))
);
--> statement-breakpoint
ALTER TABLE "turns" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "emotion_changes" ADD CONSTRAINT "emotion_changes_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emotion_changes" ADD CONSTRAINT "emotion_changes_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relations" ADD CONSTRAINT "relations_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_cases" ADD CONSTRAINT "safety_cases_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_cases" ADD CONSTRAINT "safety_cases_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_sessions" ADD CONSTRAINT "login_sessions_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_user_id_conversation_id_conversations_user_id_id_fk" FOREIGN KEY ("user_id","conversation_id") REFERENCES "public"."conversations"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "turn_order" ON "turns" USING btree ("user_id","conversation_id","source_no") WHERE "turns"."state" in ('queued','processing','paused');--> statement-breakpoint
CREATE POLICY "account_isolation" ON "accounts" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "emotion_changes" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "conversations" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "relations" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "safety_cases" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "login_sessions" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "turns" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON accounts, conversations, turns, relations, safety_cases TO ember_api;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON login_sessions, emotion_changes TO ember_api;
--> statement-breakpoint
GRANT DELETE ON relations TO ember_api;
--> statement-breakpoint
GRANT SELECT ON accounts, conversations, turns TO ember_worker;
