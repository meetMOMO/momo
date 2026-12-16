-- No content or identity fields in operational metrics. Never grant unscoped table access to the worker.
CREATE FUNCTION queue_health() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT jsonb_build_object(
 'waiting',count(*) filter(where state in ('queued','processing') and operation<>'backup'),
 'oldest',coalesce(max(extract(epoch from (now()-received_at))) filter(where state in ('queued','processing') and operation<>'backup'),0),
 'failed',count(*) filter(where state='failed'),
 'external',count(*) filter(where operation='external' and state<>'done' and attempts>0),
 'online',count(*) filter(where operation='online' and state<>'done' and received_at<now()-interval '24 hours'),
 'corrections',(select count(*) from facts where (state='pending' and valid_from<now()-interval '24 hours') or (state='blocked' and value is not null)),
 'unknown',(select count(*) from call_attempts where outcome in ('started','unknown') and receipt is null and reserved_at<now()-interval '30 seconds'),
 'escalations',(select count(*) from safety_cases where status='needs_review' or (status='pending' and created_at<now()-interval '1 minute')))
 FROM outbox
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION queue_health() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION queue_health() TO ember_worker;
--> statement-breakpoint
CREATE FUNCTION maintain_retention() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE exports SET body=null,revoked_at=now() WHERE expires_at<=now() AND revoked_at IS NULL;
 DELETE FROM login_sessions WHERE expires<=now();
 UPDATE outbox SET state='cancelled',lease_until=null WHERE operation='export' AND state in ('queued','processing','failed') AND reference IN (SELECT id FROM exports WHERE revoked_at IS NOT NULL);
 UPDATE facts SET state='blocked' WHERE state='pending' AND valid_from<now()-interval '24 hours';
 -- The structured, consented fact has its own retention period. Erase only the original text.
 WITH expired AS (UPDATE turns SET state='removed',input=null,reply=null,removed_at=now(),lease_until=null
  WHERE received_at<=now()-interval '90 days' AND state<>'removed' RETURNING conversation_id)
 UPDATE conversations SET revision=revision+1 WHERE id IN (select conversation_id from expired);
 UPDATE outbox SET state='cancelled',lease_until=null WHERE operation='memory' AND state IN ('queued','processing','failed') AND reference IN (SELECT id FROM turns WHERE state='removed');
 DELETE FROM audio_requests WHERE expires_at<=now();
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION maintain_retention() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION maintain_retention() TO ember_worker;
