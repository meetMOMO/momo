CREATE TABLE "deletions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"fact_key" text NOT NULL,
	"cutoff" integer NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"proof_hash" text NOT NULL,
	CONSTRAINT "deletions_user_id_version_unique" UNIQUE("user_id","version")
);
--> statement-breakpoint
ALTER TABLE "deletions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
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
CREATE TABLE "facts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"turn_id" uuid NOT NULL,
	"source_no" integer NOT NULL,
	"fact_key" text NOT NULL,
	"value" text,
	"state" text DEFAULT 'pending' NOT NULL,
	"valid_from" timestamp with time zone NOT NULL,
	"valid_until" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"consent_version" integer NOT NULL,
	CONSTRAINT "facts_user_id_source_no_fact_key_unique" UNIQUE("user_id","source_no","fact_key"),
	CONSTRAINT "fact_state" CHECK ("facts"."state" in ('pending','confirmed','blocked','ended'))
);
--> statement-breakpoint
ALTER TABLE "facts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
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
	CONSTRAINT "job_operation" CHECK ("outbox"."operation" in ('memory','online','external','backup','export'))
);
--> statement-breakpoint
ALTER TABLE "outbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deletions" ADD CONSTRAINT "deletions_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exports" ADD CONSTRAINT "exports_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "facts_for_key" ON "facts" USING btree ("user_id","fact_key","source_no");--> statement-breakpoint
CREATE INDEX "outbox_ready" ON "outbox" USING btree ("state","due_at");--> statement-breakpoint
CREATE POLICY "account_isolation" ON "deletions" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "exports" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "facts" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "outbox" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "background_queue" ON "outbox" AS PERMISSIVE FOR ALL TO "ember_worker" USING (true) WITH CHECK (true);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON facts, exports TO ember_api;
--> statement-breakpoint
GRANT SELECT, INSERT ON deletions TO ember_api;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON outbox TO ember_api;
--> statement-breakpoint
GRANT SELECT, UPDATE ON outbox, facts, exports TO ember_worker;
--> statement-breakpoint
GRANT SELECT ON deletions TO ember_worker;
--> statement-breakpoint
-- PostgreSQL requires column-level UPDATE privilege for SELECT FOR UPDATE. RLS binds the identity to this same key.
GRANT UPDATE (user_id) ON accounts TO ember_worker;
