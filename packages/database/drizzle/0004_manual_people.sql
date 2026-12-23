CREATE TABLE "manual_people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"relation" text NOT NULL,
	"aliases" text[] DEFAULT '{}'::text[] NOT NULL,
	"profile" jsonb,
	"state" text DEFAULT 'confirmed' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "manual_people" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "manual_people" ADD CONSTRAINT "manual_people_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "manual_people_user" ON "manual_people" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE POLICY "account_isolation" ON "manual_people" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON manual_people TO momo_api;
GRANT SELECT ON manual_people TO momo_worker;
