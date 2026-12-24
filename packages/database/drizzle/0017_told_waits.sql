ALTER TABLE "memory_items" DROP CONSTRAINT "memory_state";--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_state" CHECK (("memory_items"."kind" = 'fact' and "memory_items"."state" in ('pending','confirmed','blocked','ended') and "memory_items"."valid_from" is not null) or ("memory_items"."kind" <> 'fact' and "memory_items"."state" in ('proposed','confirmed','rejected','withdrawn','ended','superseded','blocked')) or ("memory_items"."kind" in ('trait','told') and "memory_items"."state" = 'collecting'));
--> statement-breakpoint
-- What a device heard waits as `collecting`, which the version before never lists (MOMO-US-624).
UPDATE memory_items SET state='collecting' WHERE kind='told' AND state='proposed';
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
 UPDATE memory_items SET state='blocked',proposal=null WHERE kind<>'fact' AND (state='proposed' OR (kind='told' AND state='collecting')) AND turn_id IN (SELECT id FROM turns WHERE state='removed');
 -- Evidence still being collected for a trait expires with any of its sources (MOMO-US-111).
 UPDATE memory_items m SET state='blocked',proposal=null WHERE m.kind='trait' AND m.state IN ('collecting','proposed')
  AND EXISTS (SELECT 1 FROM memory_sources s JOIN turns t ON t.id=s.turn_id WHERE s.item_id=m.id AND t.state='removed');
 DELETE FROM reply_feedback WHERE turn_id IN (SELECT id FROM turns WHERE state='removed');
 DELETE FROM audio_requests WHERE expires_at<=now();
END $$;
