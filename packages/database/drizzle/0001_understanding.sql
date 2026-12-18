CREATE TABLE "memory_sources" (
	"user_id" text NOT NULL,
	"item_id" uuid NOT NULL,
	"turn_id" uuid NOT NULL,
	"source_no" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_source_once" UNIQUE("item_id","turn_id")
);
--> statement-breakpoint
ALTER TABLE "memory_sources" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "memory_items" DROP CONSTRAINT "memory_kind";--> statement-breakpoint
ALTER TABLE "memory_items" DROP CONSTRAINT "memory_state";--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "people" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "traits" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "memory_items" ADD COLUMN "subject_id" uuid;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "intent_conflict" text;--> statement-breakpoint
ALTER TABLE "memory_sources" ADD CONSTRAINT "memory_sources_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_sources" ADD CONSTRAINT "memory_sources_item_id_memory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."memory_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_sources" ADD CONSTRAINT "memory_sources_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "memory_source_lookup" ON "memory_sources" USING btree ("user_id","source_no");--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_items_subject_id_memory_items_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."memory_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "memory_open_trait" ON "memory_items" USING btree ("user_id","key") WHERE kind = 'trait' and state in ('collecting','proposed','confirmed');--> statement-breakpoint
CREATE INDEX "memory_subject" ON "memory_items" USING btree ("subject_id");--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_subject_kind" CHECK ("memory_items"."subject_id" is null or "memory_items"."kind" = 'person');--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_kind" CHECK ("memory_items"."kind" in ('fact','event','habit','person','trait'));--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_state" CHECK (("memory_items"."kind" = 'fact' and "memory_items"."state" in ('pending','confirmed','blocked','ended') and "memory_items"."valid_from" is not null) or ("memory_items"."kind" <> 'fact' and "memory_items"."state" in ('proposed','confirmed','rejected','withdrawn','ended','superseded','blocked')) or ("memory_items"."kind" = 'trait' and "memory_items"."state" = 'collecting'));--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "valid_intent_conflict" CHECK ("turns"."intent_conflict" is null or ("turns"."intent_source" = 'rule' and "turns"."intent_conflict" in ('share','vent','advice','recall','plan','correct','task','other')));--> statement-breakpoint
CREATE POLICY "worker_collects_traits" ON "memory_items" AS PERMISSIVE FOR UPDATE TO "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '') and kind = 'trait' and state = 'collecting') WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), '') and kind = 'trait' and state in ('collecting','proposed'));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "memory_sources" AS PERMISSIVE FOR ALL TO "momo_api" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "worker_reads_sources" ON "memory_sources" AS PERMISSIVE FOR SELECT TO "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
CREATE POLICY "worker_adds_sources" ON "memory_sources" AS PERMISSIVE FOR INSERT TO "momo_worker" WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
ALTER POLICY "worker_proposes" ON "memory_items" TO momo_worker WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), '') and kind <> 'fact' and (state = 'proposed' or (kind = 'trait' and state = 'collecting')));--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below (grants, functions, triggers). People and traits, MOMO-US-110 and 111 (2026-12-17).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- The API decides, merges and deletes. The worker only reads and records new evidence for its own proposals.
GRANT SELECT, INSERT, DELETE ON memory_sources TO momo_api;
--> statement-breakpoint
GRANT SELECT, INSERT ON memory_sources TO momo_worker;
--> statement-breakpoint
-- A removed turn keeps no derived label, including a rule-versus-model conflict.
CREATE OR REPLACE FUNCTION clear_turn_intent() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog,public AS $$
BEGIN
 NEW.intent := null; NEW.intent_source := null; NEW.intent_confidence := null; NEW.intent_version := null; NEW.intent_ms := null;
 NEW.intent_conflict := null;
 RETURN NEW;
END $$;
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
 -- Evidence still being collected for a trait expires with any of its sources (MOMO-US-111).
 UPDATE memory_items m SET state='blocked',proposal=null WHERE m.kind='trait' AND m.state IN ('collecting','proposed')
  AND EXISTS (SELECT 1 FROM memory_sources s JOIN turns t ON t.id=s.turn_id WHERE s.item_id=m.id AND t.state='removed');
 DELETE FROM audio_requests WHERE expires_at<=now();
END $$;
--> statement-breakpoint
-- Adds the number of turns where an accepted rule overruled the model (label pairs only, MOMO-US-009 AC3).
CREATE OR REPLACE FUNCTION intent_health(window_seconds integer) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT jsonb_build_object(
  'total',count(*),
  'rule',count(*) filter(where intent_source='rule'),
  'model',count(*) filter(where intent_source='model'),
  'fallback',count(*) filter(where intent_source='fallback'),
  'timeout',count(*) filter(where intent_source='fault:timeout'),
  'error',count(*) filter(where intent_source='fault:error'),
  'invalid',count(*) filter(where intent_source='fault:invalid'),
  'conflict',count(*) filter(where intent_conflict is not null),
  'p95Ms',coalesce(percentile_disc(0.95) within group (order by intent_ms) filter(where intent_source<>'rule'),0),
  'labels',coalesce((select jsonb_object_agg(label,n) from (select intent as label,count(*) as n from turns
    where intent IS NOT NULL AND received_at > now() - make_interval(secs => greatest(window_seconds, 1)) group by intent) l),'{}'::jsonb))
 FROM turns WHERE intent_source IS NOT NULL AND received_at > now() - make_interval(secs => greatest(window_seconds, 1))
$$;
