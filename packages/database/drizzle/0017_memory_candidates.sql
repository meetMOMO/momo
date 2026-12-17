CREATE TABLE "memory_candidates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"turn_id" uuid NOT NULL,
	"source_no" integer NOT NULL,
	"kind" text NOT NULL,
	"slot" text NOT NULL,
	"proposal" jsonb,
	"state" text DEFAULT 'proposed' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"rules" text NOT NULL,
	"consent_version" integer NOT NULL,
	"data_version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone,
	"valid_until" timestamp with time zone,
	CONSTRAINT "memory_candidates_user_id_turn_id_kind_slot_unique" UNIQUE("user_id","turn_id","kind","slot"),
	CONSTRAINT "candidate_kind" CHECK ("memory_candidates"."kind" in ('event','habit')),
	CONSTRAINT "candidate_state" CHECK ("memory_candidates"."state" in ('proposed','confirmed','rejected','withdrawn','ended','superseded','blocked'))
);
--> statement-breakpoint
ALTER TABLE "memory_candidates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "outbox" DROP CONSTRAINT "job_operation";--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "reflection" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "events" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "memory_candidates" ADD CONSTRAINT "memory_candidates_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_candidates" ADD CONSTRAINT "memory_candidates_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "job_operation" CHECK ("outbox"."operation" in ('memory','online','external','backup','export','reflect'));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "memory_candidates" AS PERMISSIVE FOR ALL TO "ember_api", "ember_worker" USING (user_id = nullif(current_setting('ember.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('ember.user_id', true), ''));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON memory_candidates TO ember_api;
--> statement-breakpoint
-- The worker proposes from a committed source and reads its own rows. It never confirms or edits a decision.
GRANT SELECT, INSERT ON memory_candidates TO ember_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION maintain_retention() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE exports SET body=null,revoked_at=now() WHERE expires_at<=now() AND revoked_at IS NULL;
 DELETE FROM login_sessions WHERE expires<=now();
 UPDATE outbox SET state='cancelled',lease_until=null WHERE operation='export' AND state in ('queued','processing','failed') AND reference IN (SELECT id FROM exports WHERE revoked_at IS NOT NULL);
 UPDATE facts SET state='blocked' WHERE state='pending' AND valid_from<now()-interval '24 hours';
 -- The structured, consented fact has its own retention period. Erase only the original text.
 WITH expired AS (UPDATE turns SET state='removed',input=null,reply=null,removed_at=now(),lease_until=null
  WHERE received_at<=now()-interval '90 days' AND state<>'removed' RETURNING conversation_id)
 UPDATE conversations SET revision=revision+1 WHERE id IN (select conversation_id from expired);
 UPDATE outbox SET state='cancelled',lease_until=null WHERE operation IN ('memory','reflect') AND state IN ('queued','processing','failed') AND reference IN (SELECT id FROM turns WHERE state='removed');
 -- An undecided proposal needs its source. A confirmed one keeps its own period, like a fact.
 UPDATE memory_candidates SET state='blocked',proposal=null WHERE state='proposed' AND turn_id IN (SELECT id FROM turns WHERE state='removed');
 DELETE FROM audio_requests WHERE expires_at<=now();
END $$;
