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
ALTER TABLE "turns" DROP CONSTRAINT "valid_kind";--> statement-breakpoint
ALTER TABLE "safety_cases" ADD COLUMN "reason" text DEFAULT 'input' NOT NULL;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "screen" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "screen_keyword" boolean;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "screen_version" text;--> statement-breakpoint
ALTER TABLE "escalation_attempts" ADD CONSTRAINT "escalation_attempts_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "escalation_attempts" ADD CONSTRAINT "escalation_attempts_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "escalation_case" ON "escalation_attempts" USING btree ("user_id","turn_id");--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "valid_kind" CHECK ("turns"."kind" in ('normal','crisis','safe','other','fault'));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "escalation_attempts" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
-- Aggregates only: no input, account, conversation or turn identifiers leave this function.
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
GRANT EXECUTE ON FUNCTION screening_health(integer) TO ember_worker;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON escalation_attempts TO ember_api;
--> statement-breakpoint
-- Full trail for the safety lead: who was paged under which plan, and with what result. No content.
CREATE VIEW safety_ops.escalation_log AS
 SELECT turn_id AS case_id,plan_version,receiver,shift,outcome,started_at,finished_at
 FROM public.escalation_attempts;
