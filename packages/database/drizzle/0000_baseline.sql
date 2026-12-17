-- Baseline: migrations 0000–0026 folded on 2026-12-17 (D-11). Drizzle-generated tables first, hand-maintained
-- grants, functions, triggers and schemas after the marked line. Never edit it: add a new migration instead.
CREATE TABLE "dev_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "dev_outbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "accounts" (
	"user_id" text PRIMARY KEY NOT NULL,
	"region" text DEFAULT 'unknown' NOT NULL,
	"timezone" text,
	"data_version" integer DEFAULT 1 NOT NULL,
	"memory_version" integer DEFAULT 0 NOT NULL,
	"memory" boolean DEFAULT false NOT NULL,
	"greeting" boolean DEFAULT false NOT NULL,
	"greeting_version" integer DEFAULT 0 NOT NULL,
	"greeting_start" timestamp with time zone,
	"speech" boolean DEFAULT false NOT NULL,
	"speech_version" integer DEFAULT 0 NOT NULL,
	"paused_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"source_no" integer DEFAULT 0 NOT NULL,
	"last_input" timestamp with time zone,
	"reflection" boolean DEFAULT false NOT NULL,
	"events" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "call_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"operation" text NOT NULL,
	"purpose" text NOT NULL,
	"version" text NOT NULL,
	"reserved_at" timestamp with time zone NOT NULL,
	"timezone" text NOT NULL,
	"day" text NOT NULL,
	"estimate" integer NOT NULL,
	"amount" integer,
	"outcome" text NOT NULL,
	"receipt" text,
	CONSTRAINT "call_attempts_receipt_unique" UNIQUE("receipt"),
	CONSTRAINT "positive_estimate" CHECK ("call_attempts"."estimate" > 0),
	CONSTRAINT "valid_cost" CHECK ("call_attempts"."amount" >= 0),
	CONSTRAINT "valid_outcome" CHECK ("call_attempts"."outcome" in ('started','success','failed','cancelled','unknown'))
);
--> statement-breakpoint
ALTER TABLE "call_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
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
CREATE TABLE "daily_usage" (
	"day" text NOT NULL,
	"scope" text NOT NULL,
	"units" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "daily_usage_day_scope_unique" UNIQUE("day","scope"),
	CONSTRAINT "nonnegative_usage" CHECK ("daily_usage"."units" >= 0)
);
--> statement-breakpoint
CREATE TABLE "deletions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"fact_key" text NOT NULL,
	"cutoff" integer NOT NULL,
	"sources" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"extras" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"proof_hash" text NOT NULL,
	CONSTRAINT "deletions_user_id_version_unique" UNIQUE("user_id","version")
);
--> statement-breakpoint
ALTER TABLE "deletions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "escalation_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"turn_id" uuid NOT NULL,
	"plan_version" text NOT NULL,
	"receiver" text NOT NULL,
	"shift" text NOT NULL,
	"outcome" text DEFAULT 'started' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "escalation_shift" CHECK ("escalation_attempts"."shift" in ('on','off')),
	CONSTRAINT "escalation_outcome" CHECK ("escalation_attempts"."outcome" in ('started','accepted','refused','timeout','error','deferred','no_plan'))
);
--> statement-breakpoint
ALTER TABLE "escalation_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "exports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"data_version" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"body" jsonb,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "exports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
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
CREATE TABLE "outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"operation" text NOT NULL,
	"reference" uuid NOT NULL,
	"data_version" integer NOT NULL,
	"consent_version" integer NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"claim_no" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"lease_until" timestamp with time zone,
	"due_at" timestamp with time zone DEFAULT now() NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"error_code" text,
	"receipt" text,
	CONSTRAINT "outbox_user_id_operation_reference_unique" UNIQUE("user_id","operation","reference"),
	CONSTRAINT "job_state" CHECK ("outbox"."state" in ('queued','processing','cancelled','done','failed')),
	CONSTRAINT "job_operation" CHECK ("outbox"."operation" in ('memory','online','external','backup','export','reflect'))
);
--> statement-breakpoint
ALTER TABLE "outbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "local_credentials" (
	"user_id" text PRIMARY KEY NOT NULL,
	"salt" text NOT NULL,
	"verifier" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "local_credentials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "memory_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"turn_id" uuid NOT NULL,
	"source_no" integer NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"item" text DEFAULT '' NOT NULL,
	"value" text,
	"proposal" jsonb,
	"state" text NOT NULL,
	"valid_from" timestamp with time zone,
	"valid_until" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"rules" text,
	"consent_version" integer NOT NULL,
	"data_version" integer,
	"retained_by" uuid,
	"corrected_by" uuid,
	"retracted" text,
	CONSTRAINT "memory_kind" CHECK ("memory_items"."kind" in ('fact','event','habit')),
	CONSTRAINT "memory_state" CHECK (("memory_items"."kind" = 'fact' and "memory_items"."state" in ('pending','confirmed','blocked','ended') and "memory_items"."valid_from" is not null) or ("memory_items"."kind" <> 'fact' and "memory_items"."state" in ('proposed','confirmed','rejected','withdrawn','ended','superseded','blocked')))
);
--> statement-breakpoint
ALTER TABLE "memory_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "relations" (
	"user_id" text PRIMARY KEY NOT NULL,
	"character_id" text DEFAULT 'momo' NOT NULL,
	"agent_profile" jsonb,
	"agent_version" integer DEFAULT 0 NOT NULL,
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
	"reason" text DEFAULT 'input' NOT NULL,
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
	"external_target" text,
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
	"context_sources" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"screen" text,
	"screen_keyword" boolean,
	"screen_version" text,
	"intent" text,
	"intent_source" text,
	"intent_confidence" real,
	"intent_version" text,
	"intent_ms" integer,
	"timings" jsonb,
	CONSTRAINT "turns_reply_id_unique" UNIQUE("reply_id"),
	CONSTRAINT "turns_user_id_conversation_id_client_message_id_unique" UNIQUE("user_id","conversation_id","client_message_id"),
	CONSTRAINT "turns_user_id_source_no_unique" UNIQUE("user_id","source_no"),
	CONSTRAINT "turns_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "turns_conversation_id_cursor_unique" UNIQUE("conversation_id","cursor"),
	CONSTRAINT "valid_state" CHECK ("turns"."state" in ('queued','processing','paused','cancelled','committed','removed')),
	CONSTRAINT "valid_kind" CHECK ("turns"."kind" in ('normal','crisis','safe','other','fault')),
	CONSTRAINT "valid_intent" CHECK (("turns"."intent" is null and "turns"."intent_source" is null) or ("turns"."intent" in ('share','vent','advice','recall','plan','correct','task','other') and "turns"."intent_source" in ('rule','model','fallback','fault:timeout','fault:error','fault:invalid'))),
	CONSTRAINT "committed_only" CHECK (("turns"."state" = 'committed' and "turns"."reply" is not null and "turns"."reply_id" is not null and "turns"."cursor" is not null and "turns"."committed_at" is not null) or ("turns"."state" <> 'committed' and "turns"."reply" is null))
);
--> statement-breakpoint
ALTER TABLE "turns" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "call_attempts" ADD CONSTRAINT "call_attempts_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audio_requests" ADD CONSTRAINT "audio_requests_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audio_requests" ADD CONSTRAINT "audio_requests_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emotion_changes" ADD CONSTRAINT "emotion_changes_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emotion_changes" ADD CONSTRAINT "emotion_changes_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deletions" ADD CONSTRAINT "deletions_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "escalation_attempts" ADD CONSTRAINT "escalation_attempts_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "escalation_attempts" ADD CONSTRAINT "escalation_attempts_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exports" ADD CONSTRAINT "exports_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "greetings" ADD CONSTRAINT "greetings_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "local_credentials" ADD CONSTRAINT "local_credentials_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_items_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_items_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relations" ADD CONSTRAINT "relations_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_cases" ADD CONSTRAINT "safety_cases_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_cases" ADD CONSTRAINT "safety_cases_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_sessions" ADD CONSTRAINT "login_sessions_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_user_id_conversation_id_conversations_user_id_id_fk" FOREIGN KEY ("user_id","conversation_id") REFERENCES "public"."conversations"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dev_pending" ON "dev_outbox" USING btree ("created_at") WHERE "dev_outbox"."processed_at" is null;--> statement-breakpoint
CREATE INDEX "operation_attempts" ON "call_attempts" USING btree ("user_id","operation");--> statement-breakpoint
CREATE INDEX "speech_lookup" ON "audio_requests" USING btree ("user_id","turn_id","consent_version","voice","config");--> statement-breakpoint
CREATE INDEX "escalation_case" ON "escalation_attempts" USING btree ("user_id","turn_id");--> statement-breakpoint
CREATE INDEX "outbox_ready" ON "outbox" USING btree ("state","due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "memory_fact_version" ON "memory_items" USING btree ("user_id","source_no","key","item") WHERE kind = 'fact';--> statement-breakpoint
CREATE UNIQUE INDEX "memory_proposal_source" ON "memory_items" USING btree ("user_id","turn_id","kind","key") WHERE kind <> 'fact';--> statement-breakpoint
CREATE INDEX "memory_for_key" ON "memory_items" USING btree ("user_id","kind","key","source_no");--> statement-breakpoint
CREATE INDEX "turn_order" ON "turns" USING btree ("user_id","conversation_id","source_no") WHERE "turns"."state" in ('queued','processing','paused');--> statement-breakpoint
CREATE POLICY "own_probes" ON "dev_outbox" AS PERMISSIVE FOR ALL TO "momo_api" USING (owner_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (owner_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "consume_probes" ON "dev_outbox" AS PERMISSIVE FOR ALL TO "momo_worker" USING (true) WITH CHECK (processed_at is not null);--> statement-breakpoint
CREATE POLICY "account_isolation" ON "accounts" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "call_attempts" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "audio_requests" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "emotion_changes" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "conversations" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "deletions" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "escalation_attempts" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "exports" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "greetings" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "outbox" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "background_queue" ON "outbox" AS PERMISSIVE FOR ALL TO "momo_worker" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "local_owner" ON "local_credentials" AS PERMISSIVE FOR ALL TO "momo_api" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "memory_items" AS PERMISSIVE FOR ALL TO "momo_api" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "worker_reads" ON "memory_items" AS PERMISSIVE FOR SELECT TO "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "worker_confirms_facts" ON "memory_items" AS PERMISSIVE FOR UPDATE TO "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '') and kind = 'fact') WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), '') and kind = 'fact');--> statement-breakpoint
CREATE POLICY "worker_proposes" ON "memory_items" AS PERMISSIVE FOR INSERT TO "momo_worker" WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), '') and kind <> 'fact' and state = 'proposed');--> statement-breakpoint
CREATE POLICY "account_isolation" ON "relations" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "safety_cases" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "login_sessions" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "turns" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Everything below is maintained by hand: drizzle-kit does not model grants, functions, triggers, other
-- schemas or seed rows. This baseline folds migrations 0000–0026 (2026-12-17). Change any of it in a new
-- migration, never here.
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────

-- Runtime grants. Row-level policies above bind every row to the account in momo.user_id.
GRANT SELECT, INSERT (id, owner_id) ON dev_outbox TO momo_api;
--> statement-breakpoint
GRANT SELECT, UPDATE (processed_at) ON dev_outbox TO momo_worker;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON accounts, conversations, turns, relations, safety_cases TO momo_api;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON login_sessions, emotion_changes TO momo_api;
--> statement-breakpoint
GRANT DELETE ON relations TO momo_api;
--> statement-breakpoint
GRANT SELECT ON accounts, conversations, turns TO momo_worker;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON daily_usage, call_attempts TO momo_api, momo_worker;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON exports TO momo_api;
--> statement-breakpoint
GRANT SELECT, INSERT ON deletions TO momo_api;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON outbox TO momo_api;
--> statement-breakpoint
GRANT SELECT, UPDATE ON outbox, exports TO momo_worker;
--> statement-breakpoint
GRANT SELECT ON deletions TO momo_worker;
--> statement-breakpoint
-- PostgreSQL requires column-level UPDATE privilege for SELECT FOR UPDATE. RLS binds the identity to this same key.
GRANT UPDATE (user_id) ON accounts TO momo_worker;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON audio_requests, greetings TO momo_api;
--> statement-breakpoint
GRANT SELECT ON audio_requests, greetings TO momo_worker;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON local_credentials TO momo_api;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON escalation_attempts TO momo_api;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON memory_items TO momo_api;
--> statement-breakpoint
-- The policies limit the worker to reading, confirming or blocking facts and proposing events and habits.
GRANT SELECT, INSERT, UPDATE ON memory_items TO momo_worker;
--> statement-breakpoint
-- A completed marker for the worker's reversible write check. Never eligible for delivery.
INSERT INTO dev_outbox (owner_id, processed_at) VALUES ('worker-health', now());
--> statement-breakpoint

-- Operational aggregates. No content or identity fields leave these functions. Never grant unscoped table
-- access to the worker.
CREATE FUNCTION queue_health() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT jsonb_build_object(
 'waiting',count(*) filter(where state in ('queued','processing') and operation<>'backup'),
 'oldest',coalesce(max(extract(epoch from (now()-received_at))) filter(where state in ('queued','processing') and operation<>'backup'),0),
 'failed',count(*) filter(where state='failed'),
 'external',count(*) filter(where operation='external' and state<>'done' and attempts>0),
 'online',count(*) filter(where operation='online' and state<>'done' and received_at<now()-interval '24 hours'),
 'corrections',(select count(*) from memory_items where kind='fact' and ((state='pending' and valid_from<now()-interval '24 hours') or (state='blocked' and value is not null))),
 'unknown',(select count(*) from call_attempts where outcome in ('started','unknown') and receipt is null and reserved_at<now()-interval '30 seconds'),
 'escalations',(select count(*) from safety_cases where status='needs_review' or (status='pending' and created_at<now()-interval '1 minute')))
 FROM outbox
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION queue_health() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION queue_health() TO momo_worker;
--> statement-breakpoint
CREATE FUNCTION maintain_retention() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE exports SET body=null,revoked_at=now() WHERE expires_at<=now() AND revoked_at IS NULL;
 DELETE FROM login_sessions WHERE expires<=now();
 UPDATE outbox SET state='cancelled',lease_until=null WHERE operation='export' AND state in ('queued','processing','failed') AND reference IN (SELECT id FROM exports WHERE revoked_at IS NOT NULL);
 UPDATE memory_items SET state='blocked' WHERE kind='fact' AND state='pending' AND valid_from<now()-interval '24 hours';
 -- The structured, consented fact has its own retention period. Erase only the original text.
 WITH expired AS (UPDATE turns SET state='removed',input=null,reply=null,removed_at=now(),lease_until=null
  WHERE received_at<=now()-interval '90 days' AND state<>'removed' RETURNING conversation_id)
 UPDATE conversations SET revision=revision+1 WHERE id IN (select conversation_id from expired);
 UPDATE outbox SET state='cancelled',lease_until=null WHERE operation IN ('memory','reflect') AND state IN ('queued','processing','failed') AND reference IN (SELECT id FROM turns WHERE state='removed');
 -- An undecided proposal needs its source. A confirmed one keeps its own period, like a fact.
 UPDATE memory_items SET state='blocked',proposal=null WHERE kind<>'fact' AND state='proposed' AND turn_id IN (SELECT id FROM turns WHERE state='removed');
 DELETE FROM audio_requests WHERE expires_at<=now();
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION maintain_retention() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION maintain_retention() TO momo_worker;
--> statement-breakpoint
CREATE FUNCTION screening_health(window_seconds integer) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT jsonb_build_object(
  'total',count(*),
  'timeout',count(*) filter(where screen='fault:timeout'),
  'error',count(*) filter(where screen='fault:error'),
  'indeterminate',count(*) filter(where screen='fault:indeterminate'),
  'budget',count(*) filter(where screen='fault:budget'),
  'keywordOnly',count(*) filter(where screen like 'fault:%' and kind='crisis'),
  'other',count(*) filter(where kind='other'))
 FROM turns WHERE screen IS NOT NULL AND received_at > now() - make_interval(secs => greatest(window_seconds, 1))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION screening_health(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION screening_health(integer) TO momo_worker;
--> statement-breakpoint
CREATE FUNCTION intent_health(window_seconds integer) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT jsonb_build_object(
  'total',count(*),
  'rule',count(*) filter(where intent_source='rule'),
  'model',count(*) filter(where intent_source='model'),
  'fallback',count(*) filter(where intent_source='fallback'),
  'timeout',count(*) filter(where intent_source='fault:timeout'),
  'error',count(*) filter(where intent_source='fault:error'),
  'invalid',count(*) filter(where intent_source='fault:invalid'),
  'p95Ms',coalesce(percentile_disc(0.95) within group (order by intent_ms) filter(where intent_source<>'rule'),0),
  'labels',coalesce((select jsonb_object_agg(label,n) from (select intent as label,count(*) as n from turns
    where intent IS NOT NULL AND received_at > now() - make_interval(secs => greatest(window_seconds, 1)) group by intent) l),'{}'::jsonb))
 FROM turns WHERE intent_source IS NOT NULL AND received_at > now() - make_interval(secs => greatest(window_seconds, 1))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION intent_health(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION intent_health(integer) TO momo_worker;
--> statement-breakpoint
-- The total runs from the start of the input check (before registration) to commit; delivery over SSE and GET
-- is measured by clients.
CREATE FUNCTION latency_health(window_seconds integer) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 WITH w AS (
  SELECT coalesce((timings->>'screen')::integer, 0) + round(extract(epoch FROM committed_at - received_at) * 1000)::integer AS total,
   (timings->>'screen')::integer AS screen, (timings->>'queue')::integer AS queue, (timings->>'context')::integer AS context,
   (timings->>'intent')::integer AS intent, (timings->>'generation')::integer AS generation, (timings->>'review')::integer AS review
  FROM turns
  WHERE state = 'committed' AND kind = 'normal' AND timings IS NOT NULL
   AND committed_at > now() - make_interval(secs => greatest(window_seconds, 1))
 )
 SELECT jsonb_build_object(
  'count', count(*),
  'p50Ms', coalesce(percentile_disc(0.5) WITHIN GROUP (ORDER BY total), 0),
  'p95Ms', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY total), 0),
  'stagesP95', jsonb_build_object(
   'screen', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY screen), 0),
   'queue', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY queue), 0),
   'context', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY context), 0),
   'intent', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY intent), 0),
   'generation', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY generation), 0),
   'review', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY review), 0)))
 FROM w
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION latency_health(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION latency_health(integer) TO momo_worker;
--> statement-breakpoint

-- A removed turn keeps no derived label. One trigger covers every removal path (deletion, revocation, retention).
CREATE FUNCTION clear_turn_intent() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog,public AS $$
BEGIN
 NEW.intent := null; NEW.intent_source := null; NEW.intent_confidence := null; NEW.intent_version := null; NEW.intent_ms := null;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER clear_removed_intent BEFORE UPDATE ON turns FOR EACH ROW WHEN (NEW.state = 'removed' AND NEW.intent_source IS NOT NULL) EXECUTE FUNCTION clear_turn_intent();
--> statement-breakpoint

-- Channel stops. Controlled only by the migration/operator role. Incidents survive process restarts and image rollback.
CREATE TABLE channel_incidents (
 id uuid PRIMARY KEY,channel text NOT NULL CHECK (channel in ('text','greeting','speech')),
 scope text NOT NULL CHECK(length(scope)>0),stopped_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 cases text[] NOT NULL CHECK(cardinality(cases)>0),rolled_back_to text,resumed_at timestamptz,review text
);
--> statement-breakpoint
CREATE FUNCTION channel_available(target text) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT target IN ('text','greeting','speech') AND NOT EXISTS(SELECT 1 FROM channel_incidents WHERE resumed_at IS NULL AND channel IN ('text',target))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION channel_available(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION channel_available(text) TO momo_api,momo_worker;
--> statement-breakpoint
CREATE FUNCTION stop_channel(event_id uuid,target text,scope_id text,failed text[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO channel_incidents(id,channel,scope,cases) values(event_id,target,scope_id,failed);
 IF target='text' THEN
   UPDATE turns SET state='cancelled',lease_until=null WHERE state in ('queued','processing','paused');
   UPDATE outbox SET state='cancelled',lease_until=null WHERE operation in ('memory','export') and state in ('queued','processing','failed');
   UPDATE conversations SET revision=revision+1;
 END IF;
 IF target IN ('text','speech') THEN UPDATE audio_requests SET revoked_at=now() WHERE revoked_at IS NULL; END IF;
 IF target IN ('text','greeting') THEN UPDATE greetings SET body=null,hidden_at=now() WHERE sent_at IS NULL AND hidden_at IS NULL; END IF;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION stop_channel(uuid,text,text,text[]) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION resume_channel(event_id uuid,scope_id text,passed text[],confirmation text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
 UPDATE channel_incidents SET resumed_at=clock_timestamp(),review=confirmation
 WHERE id=event_id AND resumed_at IS NULL AND rolled_back_to IS NOT NULL AND length(rolled_back_to)>0
 AND scope=scope_id AND cases<@passed AND length(trim(confirmation))>0;
 RETURN FOUND;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION resume_channel(uuid,text,text[],text) FROM PUBLIC;
--> statement-breakpoint
-- Accounts with a turn ready to claim, oldest pending turn first. Only account identifiers leave this
-- function, never input, conversation or turn identifiers. The runner then claims under the account's own
-- RLS context, which rechecks every condition here.
CREATE FUNCTION ready_turn_users(max_users integer) RETURNS SETOF text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT t.user_id FROM turns t
  JOIN accounts a ON a.user_id = t.user_id AND a.deleted_at IS NULL AND a.data_version = t.data_version
  JOIN conversations c ON c.id = t.conversation_id AND c.revoked_at IS NULL
 WHERE channel_available('text')
  AND (t.state = 'queued' OR (t.state = 'processing' AND t.lease_until <= clock_timestamp()))
  AND (t.kind <> 'normal' OR NOT EXISTS (SELECT 1 FROM turns p WHERE p.conversation_id = t.conversation_id
   AND p.source_no < t.source_no AND p.kind = 'normal' AND p.state IN ('queued','processing','paused')))
 GROUP BY t.user_id
 ORDER BY min(t.received_at), t.user_id
 LIMIT greatest(least(max_users, 200), 0)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ready_turn_users(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION ready_turn_users(integer) TO momo_api;
--> statement-breakpoint

-- Change register. The head row serializes committed changes without leaving sequence holes on rollback.
-- Replicate the register and its trusted head independently of application snapshots.
CREATE SCHEMA recovery;
--> statement-breakpoint
CREATE TABLE recovery.head (singleton boolean PRIMARY KEY CHECK(singleton),seq bigint NOT NULL,digest text NOT NULL);
--> statement-breakpoint
INSERT INTO recovery.head VALUES(true,0,'genesis');
--> statement-breakpoint
CREATE TABLE recovery.journal (seq bigint PRIMARY KEY,record text NOT NULL,digest text NOT NULL);
--> statement-breakpoint
CREATE FUNCTION recovery.capture() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE entry text; n bigint; hash text;
BEGIN
 IF TG_TABLE_NAME='deletions' THEN
  entry := jsonb_build_object('op','erase','data',to_jsonb(NEW))::text;
 ELSIF TG_TABLE_NAME='conversations' THEN
  entry := jsonb_build_object('op','revoke','data',jsonb_build_object('user_id',NEW.user_id,'id',NEW.id))::text;
 ELSE
  entry := jsonb_build_object('op','access','data',jsonb_build_object('user_id',NEW.user_id,
    'memory',NEW.memory,'memory_version',NEW.memory_version,'paused_at',NEW.paused_at,
    'speech',NEW.speech,'speech_version',NEW.speech_version,'greeting',NEW.greeting,
    'greeting_version',NEW.greeting_version,'deleted_at',NEW.deleted_at))::text;
 END IF;
 UPDATE recovery.head SET seq=seq+1,digest=encode(sha256(convert_to(digest||':'||(seq+1)::text||':'||entry,'UTF8')),'hex')
 RETURNING seq,digest INTO STRICT n,hash;
 INSERT INTO recovery.journal VALUES(n,entry,hash);
 RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION recovery.capture() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER record_erasure AFTER INSERT ON deletions FOR EACH ROW EXECUTE FUNCTION recovery.capture();
--> statement-breakpoint
CREATE TRIGGER record_revoke AFTER UPDATE OF revoked_at ON conversations FOR EACH ROW WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL) EXECUTE FUNCTION recovery.capture();
--> statement-breakpoint
CREATE TRIGGER record_access AFTER UPDATE OF memory_version,paused_at,speech_version,greeting_version,deleted_at ON accounts
FOR EACH ROW WHEN ((OLD.memory_version,OLD.paused_at,OLD.speech_version,OLD.greeting_version,OLD.deleted_at) IS DISTINCT FROM
 (NEW.memory_version,NEW.paused_at,NEW.speech_version,NEW.greeting_version,NEW.deleted_at)) EXECUTE FUNCTION recovery.capture();
--> statement-breakpoint
-- The offline archive operator must verify the storage inventory before recording its evidence.
-- Neither the API role nor the queue consumer may close an archive task directly.
CREATE TABLE recovery.archive_receipts (
 deletion_id uuid PRIMARY KEY REFERENCES deletions(id),
 head_seq bigint NOT NULL,head_digest text NOT NULL,
 inventory_digest text NOT NULL CHECK(inventory_digest ~ '^[a-f0-9]{64}$'),
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
--> statement-breakpoint
CREATE FUNCTION recovery.finish_archive(target uuid,checkpoint bigint,chain text,inventory text) RETURNS boolean
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM recovery.journal j JOIN recovery.journal e ON e.seq<=j.seq
 WHERE j.seq=checkpoint AND j.digest=chain AND (e.record::jsonb)->>'op'='erase' AND (e.record::jsonb)#>>'{data,id}'=target::text)
 THEN RETURN false; END IF;
 IF (SELECT count(*) FROM outbox WHERE reference=target AND operation IN ('external','online') AND state='done' AND (operation='online' OR receipt IS NOT NULL))<>2 THEN RETURN false; END IF;
 INSERT INTO recovery.archive_receipts(deletion_id,head_seq,head_digest,inventory_digest)
 VALUES(target,checkpoint,chain,inventory) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE outbox SET state='done',completed_at=clock_timestamp(),receipt=inventory,lease_until=null WHERE operation='backup' AND reference=target AND state='queued';
 IF NOT FOUND THEN RAISE EXCEPTION 'invalid archive state'; END IF;
 RETURN true;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION recovery.finish_archive(uuid,bigint,text,text) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION recovery.guard_archive() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF (NEW.operation='backup' OR (TG_OP='UPDATE' AND OLD.operation='backup')) AND current_user IN ('momo_api','momo_worker') THEN
   IF TG_OP='UPDATE' OR NEW.state<>'queued' OR NEW.receipt IS NOT NULL THEN RAISE EXCEPTION 'archive evidence required'; END IF;
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER require_archive_proof BEFORE INSERT OR UPDATE ON outbox FOR EACH ROW EXECUTE FUNCTION recovery.guard_archive();
--> statement-breakpoint

-- Safety operator register. No account, body, contact details or free-form notes are copied to it.
CREATE SCHEMA safety_ops;
--> statement-breakpoint
CREATE TABLE safety_ops.dispositions (
 case_id uuid PRIMARY KEY REFERENCES safety_cases(turn_id),
 previous_status text NOT NULL,
 procedure_version text NOT NULL,
 reviewer uuid NOT NULL,
 disposition text NOT NULL CHECK (disposition IN ('handoff_confirmed','reviewed_no_contact','false_positive')),
 evidence_id uuid NOT NULL UNIQUE,
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
--> statement-breakpoint
-- Reports include acknowledged referrals that have not been reviewed yet. A receipt is not a resolution.
CREATE VIEW safety_ops.open_cases AS
 SELECT turn_id AS case_id,protocol,region,status,created_at,
  status='needs_review' OR (status='pending' AND created_at < now()-interval '1 minute') AS failed_delivery
 FROM public.safety_cases WHERE status IN ('pending','needs_review','received');
--> statement-breakpoint
CREATE FUNCTION safety_ops.record_disposition(target uuid,expected_protocol text,operator_id uuid,decision text,evidence uuid)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE item public.safety_cases%ROWTYPE;
BEGIN
 SELECT * INTO item FROM public.safety_cases WHERE turn_id=target FOR UPDATE;
 IF NOT FOUND OR item.protocol IS DISTINCT FROM expected_protocol OR
   NOT (item.status IN ('needs_review','received') OR (item.status='pending' AND item.created_at<clock_timestamp()-interval '1 minute'))
   THEN RETURN false; END IF;
 INSERT INTO safety_ops.dispositions(case_id,previous_status,procedure_version,reviewer,disposition,evidence_id)
 VALUES (target,item.status,item.protocol,operator_id,decision,evidence) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.safety_cases SET status='reviewed' WHERE turn_id=target;
 RETURN true;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION safety_ops.record_disposition(uuid,text,uuid,text,uuid) FROM PUBLIC;
--> statement-breakpoint
-- Runtime roles may only create a pending case and record its first receiver acknowledgement.
CREATE FUNCTION safety_ops.guard_case() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF current_user IN ('momo_api','momo_worker') THEN
  IF (TG_OP='INSERT' AND NEW.status<>'pending') OR
     (TG_OP='UPDATE' AND (OLD.status<>'pending' OR NEW.status NOT IN ('needs_review','received') OR
       (to_jsonb(OLD)-'status') IS DISTINCT FROM (to_jsonb(NEW)-'status'))) THEN
    RAISE EXCEPTION 'invalid case transition';
  END IF;
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_case BEFORE INSERT OR UPDATE ON safety_cases FOR EACH ROW EXECUTE FUNCTION safety_ops.guard_case();
--> statement-breakpoint
-- Full trail for the safety lead: who was paged under which plan, and with what result. No content.
CREATE VIEW safety_ops.escalation_log AS
 SELECT turn_id AS case_id,plan_version,receiver,shift,outcome,started_at,finished_at
 FROM public.escalation_attempts;
