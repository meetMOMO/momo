-- Controlled only by the migration/operator role. Incidents survive process restarts and image rollback.
CREATE TABLE channel_incidents (
 id uuid PRIMARY KEY,channel text NOT NULL CHECK (channel in ('text','greeting','speech')),
 scope text NOT NULL CHECK(length(scope)>0),stopped_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 cases text[] NOT NULL CHECK(cardinality(cases)>0),rolled_back_to text,resumed_at timestamptz,review text
);
--> statement-breakpoint
CREATE FUNCTION channel_available(target text) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT target IN ('text','greeting','speech') AND NOT EXISTS(SELECT 1 FROM channel_incidents WHERE resumed_at IS NULL AND channel IN ('text',target))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION channel_available(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION channel_available(text) TO ember_api,ember_worker;
--> statement-breakpoint
CREATE FUNCTION stop_channel(event_id uuid,target text,scope_id text,failed text[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO channel_incidents(id,channel,scope,cases) values(event_id,target,scope_id,failed);
 IF target='text' THEN
   UPDATE turns SET state='cancelled',lease_until=null WHERE state in ('queued','processing','paused');
   UPDATE outbox SET state='cancelled',lease_until=null WHERE operation in ('memory','export') and state in ('queued','processing','failed');
   UPDATE conversations SET revision=revision+1;
 END IF;
 IF target IN ('text','speech') THEN UPDATE audio_requests SET revoked_at=now() WHERE revoked_at IS NULL; END IF;
 IF target IN ('text','greeting') THEN UPDATE greetings SET body=null,hidden_at=now() WHERE sent_at IS NULL AND hidden_at IS NULL; END IF;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION stop_channel(uuid,text,text,text[]) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION resume_channel(event_id uuid,scope_id text,passed text[],confirmation text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
 UPDATE channel_incidents SET resumed_at=clock_timestamp(),review=confirmation
 WHERE id=event_id AND resumed_at IS NULL AND rolled_back_to IS NOT NULL AND length(rolled_back_to)>0
 AND scope=scope_id AND cases<@passed AND length(trim(confirmation))>0;
 RETURN FOUND;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION resume_channel(uuid,text,text[],text) FROM PUBLIC;
