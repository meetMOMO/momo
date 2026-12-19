ALTER TABLE "turns" ADD COLUMN "message_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "received_timezone" text;
--> statement-breakpoint
-- The receipt zone is used only for calendar interpretation. Remove it with the source text.
CREATE FUNCTION clear_turn_timezone() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog,public AS $$
BEGIN
 NEW.received_timezone := null;
 NEW.message_at := null;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER clear_removed_timezone BEFORE UPDATE ON turns FOR EACH ROW
 WHEN ((NEW.state IN ('removed','cancelled') OR NEW.kind <> 'normal') AND NEW.received_timezone IS NOT NULL)
 EXECUTE FUNCTION clear_turn_timezone();
--> statement-breakpoint
-- A historical effective date must not expire a newly queued fact. Use the insertion time for the
-- 24-hour confirmation deadline everywhere, including the monitor and retention sweep.
CREATE OR REPLACE FUNCTION queue_health() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT jsonb_build_object(
 'waiting',count(*) filter(where state in ('queued','processing') and operation<>'backup'),
 'oldest',coalesce(max(extract(epoch from (now()-received_at))) filter(where state in ('queued','processing') and operation<>'backup'),0),
 'failed',count(*) filter(where state='failed'),
 'external',count(*) filter(where operation='external' and state<>'done' and attempts>0),
 'online',count(*) filter(where operation='online' and state<>'done' and received_at<now()-interval '24 hours'),
 'corrections',(select count(*) from memory_items where kind='fact' and ((state='pending' and created_at<now()-interval '24 hours') or (state='blocked' and value is not null))),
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
 UPDATE memory_items SET state='blocked' WHERE kind='fact' AND state='pending' AND created_at<now()-interval '24 hours';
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
