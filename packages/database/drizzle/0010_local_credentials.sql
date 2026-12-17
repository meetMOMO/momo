CREATE TABLE "local_credentials" (
	"user_id" text PRIMARY KEY NOT NULL,
	"salt" text NOT NULL,
	"verifier" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "local_credentials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "local_credentials" ADD CONSTRAINT "local_credentials_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "local_owner" ON "local_credentials" AS PERMISSIVE FOR ALL TO "ember_api" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON local_credentials TO ember_api;
