CREATE TABLE "dev_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "dev_outbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "dev_pending" ON "dev_outbox" USING btree ("created_at") WHERE "dev_outbox"."processed_at" is null;--> statement-breakpoint
CREATE POLICY "own_probes" ON "dev_outbox" AS PERMISSIVE FOR ALL TO "ember_api" USING (owner_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (owner_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "consume_probes" ON "dev_outbox" AS PERMISSIVE FOR ALL TO "ember_worker" USING (true) WITH CHECK (processed_at is not null);
--> statement-breakpoint
GRANT SELECT, INSERT (id, owner_id) ON dev_outbox TO ember_api;
--> statement-breakpoint
GRANT SELECT, UPDATE (processed_at) ON dev_outbox TO ember_worker;
--> statement-breakpoint
-- A completed marker for the worker's reversible write check. Never eligible for delivery.
INSERT INTO dev_outbox (owner_id, processed_at) VALUES ('worker-health', now());
