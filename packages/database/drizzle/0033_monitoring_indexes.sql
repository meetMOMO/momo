-- The numbers the worker reads every second or ten went through whole tables, so they cost more with every message ever
-- sent (MOMO-US-506). Only indexes, and one function that counts the same, so a program from before this still runs on the
-- database after a rollback (MOMO-US-402).
--
-- Chat goes on during a deployment, and building these keeps whoever writes waiting: one to two seconds with a few hundred
-- thousand messages. A migration is one transaction, which rules out building them CONCURRENTLY. The tables are taken
-- before any work, so that a program holding one of them does not wait for us at the next. The migration role has no time
-- limits of its own. If the tables are not free within two seconds, nothing changes and the deployment can be run again.
SET LOCAL lock_timeout='2s';
--> statement-breakpoint
LOCK TABLE turns,outbox,call_attempts IN SHARE MODE;
--> statement-breakpoint
CREATE INDEX "attempts_unknown" ON "call_attempts" USING btree ("reserved_at") WHERE "call_attempts"."outcome" in ('started','unknown') and "call_attempts"."receipt" is null;
--> statement-breakpoint
CREATE INDEX "outbox_open" ON "outbox" USING btree ("state") WHERE "outbox"."state" <> 'done';
--> statement-breakpoint
CREATE INDEX "turn_received" ON "turns" USING btree ("received_at");
--> statement-breakpoint
CREATE INDEX "turn_committed" ON "turns" USING btree ("committed_at");
--> statement-breakpoint
CREATE INDEX "turn_kept" ON "turns" USING btree ("received_at") WHERE "turns"."state" <> 'removed';
--> statement-breakpoint
-- As before (MOMO-US-506), without the jobs that are done. None of the numbers counts those.
CREATE OR REPLACE FUNCTION queue_health() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT jsonb_build_object(
 'waiting',count(*) filter(where state in ('queued','processing') and operation<>'backup'),
 'oldest',coalesce(max(extract(epoch from (now()-received_at))) filter(where state in ('queued','processing') and operation<>'backup'),0),
 'failed',count(*) filter(where state='failed'),
 'external',count(*) filter(where operation='external' and state<>'done' and attempts>0),
 'online',count(*) filter(where operation='online' and state<>'done' and received_at<now()-interval '24 hours'),
 'corrections',(select count(*) from memory_items where kind='fact' and ((state='pending' and created_at<now()-interval '24 hours') or (state='blocked' and value is not null))),
 'unknown',(select count(*) from call_attempts where outcome in ('started','unknown') and receipt is null and reserved_at<now()-interval '30 seconds'
   and reserved_at>coalesce((select m.at from admin.marks m where m.name='unknown'),'-infinity')),
 'escalations',(select count(*) from safety_cases where status='needs_review' or (status='pending' and created_at<now()-interval '1 minute')))
 FROM outbox WHERE state<>'done'
$$;
--> statement-breakpoint
-- What comes after this in the same run waits as long as it always did.
SET LOCAL lock_timeout TO DEFAULT;
