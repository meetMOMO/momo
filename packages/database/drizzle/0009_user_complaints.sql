CREATE TABLE "complaints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"category" text NOT NULL,
	"body" text,
	"state" text DEFAULT 'received' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	CONSTRAINT "complaints_kind" CHECK ("complaints"."kind" in ('complaint','appeal')),
	CONSTRAINT "complaints_category" CHECK ("complaints"."category" in ('content','identity','privacy','account','other')),
	CONSTRAINT "complaints_state" CHECK ("complaints"."state" in ('received','resolved')),
	CONSTRAINT "complaints_body" CHECK ("complaints"."body" is null or char_length("complaints"."body") between 1 and 2000)
);
--> statement-breakpoint
ALTER TABLE "complaints" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "complaints_user" ON "complaints" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE POLICY "account_isolation" ON "complaints" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. Complaints, appeals and exit requests, MOMO-US-013 (2026-12-21).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- The API files a complaint and a full deletion clears its text, nothing else. The worker only reads, to build an
-- export of the user's own complaints. No role can delete a row, so a receipt outlives the text it was filed with.
GRANT SELECT, INSERT ON complaints TO momo_api;
GRANT UPDATE (body) ON complaints TO momo_api;
GRANT SELECT ON complaints TO momo_worker;
