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
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_items_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_items_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "memory_fact_version" ON "memory_items" USING btree ("user_id","source_no","key","item") WHERE kind = 'fact';--> statement-breakpoint
CREATE UNIQUE INDEX "memory_proposal_source" ON "memory_items" USING btree ("user_id","turn_id","kind","key") WHERE kind <> 'fact';--> statement-breakpoint
CREATE INDEX "memory_for_key" ON "memory_items" USING btree ("user_id","kind","key","source_no");--> statement-breakpoint
CREATE POLICY "account_isolation" ON "memory_items" AS PERMISSIVE FOR ALL TO "momo_api" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "worker_reads" ON "memory_items" AS PERMISSIVE FOR SELECT TO "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "worker_confirms_facts" ON "memory_items" AS PERMISSIVE FOR UPDATE TO "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '') and kind = 'fact') WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), '') and kind = 'fact');--> statement-breakpoint
CREATE POLICY "worker_proposes" ON "memory_items" AS PERMISSIVE FOR INSERT TO "momo_worker" WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), '') and kind <> 'fact' and state = 'proposed');--> statement-breakpoint
-- Move every fact and every proposal. Identifiers, sources, states, intervals and versions are kept.
INSERT INTO memory_items(id,user_id,turn_id,source_no,kind,key,item,value,state,valid_from,valid_until,decided_at,created_at,consent_version,retained_by,corrected_by,retracted)
 SELECT id,user_id,turn_id,source_no,'fact',fact_key,item,value,state,valid_from,valid_until,confirmed_at,valid_from,consent_version,retained_by,corrected_by,retracted FROM facts;
--> statement-breakpoint
INSERT INTO memory_items(id,user_id,turn_id,source_no,kind,key,proposal,state,valid_until,decided_at,created_at,revision,rules,consent_version,data_version)
 SELECT id,user_id,turn_id,source_no,kind,slot,proposal,state,valid_until,decided_at,created_at,revision,rules,consent_version,data_version FROM memory_candidates;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON memory_items TO momo_api;
--> statement-breakpoint
-- The policies limit the worker to reading, confirming or blocking facts and proposing events and habits.
GRANT SELECT, INSERT, UPDATE ON memory_items TO momo_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION queue_health() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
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
CREATE OR REPLACE FUNCTION maintain_retention() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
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
