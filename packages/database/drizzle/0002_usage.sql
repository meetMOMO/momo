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
CREATE TABLE "daily_usage" (
	"day" text NOT NULL,
	"scope" text NOT NULL,
	"units" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "daily_usage_day_scope_unique" UNIQUE("day","scope"),
	CONSTRAINT "nonnegative_usage" CHECK ("daily_usage"."units" >= 0)
);
--> statement-breakpoint
ALTER TABLE "call_attempts" ADD CONSTRAINT "call_attempts_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "operation_attempts" ON "call_attempts" USING btree ("user_id","operation");--> statement-breakpoint
CREATE POLICY "account_isolation" ON "call_attempts" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON daily_usage, call_attempts TO ember_api, ember_worker;
