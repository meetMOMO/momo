CREATE TABLE "audio_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"turn_id" uuid NOT NULL,
	"consent_version" integer NOT NULL,
	"config" text NOT NULL,
	"voice" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"state" text DEFAULT 'ready' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audio_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "greetings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"source_no" integer NOT NULL,
	"consent_version" integer NOT NULL,
	"data_version" integer NOT NULL,
	"policy" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"hidden_at" timestamp with time zone,
	"body" text,
	CONSTRAINT "greetings_user_id_source_no_unique" UNIQUE("user_id","source_no")
);
--> statement-breakpoint
ALTER TABLE "greetings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "greeting" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "greeting_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "greeting_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "speech" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "speech_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "deletions" ADD COLUMN "sources" integer[] DEFAULT '{}'::integer[] NOT NULL;--> statement-breakpoint
ALTER TABLE "deletions" ADD COLUMN "extras" integer[] DEFAULT '{}'::integer[] NOT NULL;--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "retained_by" uuid;--> statement-breakpoint
ALTER TABLE "audio_requests" ADD CONSTRAINT "audio_requests_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audio_requests" ADD CONSTRAINT "audio_requests_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "greetings" ADD CONSTRAINT "greetings_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "speech_lookup" ON "audio_requests" USING btree ("user_id","turn_id","consent_version","voice","config");--> statement-breakpoint
CREATE POLICY "account_isolation" ON "audio_requests" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "greetings" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON audio_requests, greetings TO ember_api;
--> statement-breakpoint
GRANT SELECT ON audio_requests, greetings TO ember_worker;
