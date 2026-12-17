CREATE TABLE "companion_agents" (
	"user_id" text NOT NULL,
	"role" text DEFAULT 'momo' NOT NULL,
	"backend" text NOT NULL,
	"agent_id" text NOT NULL,
	"projection" text,
	"data_version" integer,
	"consent_version" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "companion_agents_user_id_role_pk" PRIMARY KEY("user_id","role")
);
--> statement-breakpoint
ALTER TABLE "companion_agents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "companion_agents" ADD CONSTRAINT "companion_agents_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "account_isolation" ON "companion_agents" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON companion_agents TO ember_api;
--> statement-breakpoint
-- The worker only verifies that a deletion left no stale or revoked replica behind.
GRANT SELECT ON companion_agents TO ember_worker;
