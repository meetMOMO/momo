-- Accounts with a turn ready to claim, oldest pending turn first. Only account identifiers leave this
-- function, never input, conversation or turn identifiers. The runner then claims under the account's own
-- RLS context, which rechecks every condition here. It replaces polling every known account each second.
CREATE FUNCTION ready_turn_users(max_users integer) RETURNS SETOF text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT t.user_id FROM turns t
  JOIN accounts a ON a.user_id = t.user_id AND a.deleted_at IS NULL AND a.data_version = t.data_version
  JOIN conversations c ON c.id = t.conversation_id AND c.revoked_at IS NULL
 WHERE channel_available('text')
  AND (t.state = 'queued' OR (t.state = 'processing' AND t.lease_until <= clock_timestamp()))
  AND (t.kind <> 'normal' OR NOT EXISTS (SELECT 1 FROM turns p WHERE p.conversation_id = t.conversation_id
   AND p.source_no < t.source_no AND p.kind = 'normal' AND p.state IN ('queued','processing','paused')))
 GROUP BY t.user_id
 ORDER BY min(t.received_at), t.user_id
 LIMIT greatest(least(max_users, 200), 0)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ready_turn_users(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION ready_turn_users(integer) TO momo_api;
