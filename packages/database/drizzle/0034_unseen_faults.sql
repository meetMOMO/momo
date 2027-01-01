-- Faults nobody was told about, MOMO-US-412 (2027-01-01): a region that is down while another one works, and expired data
-- that is not cleaned up. A program from before this still runs on the database after a rollback (MOMO-US-402).
--
-- Logins are written all the time. If the tables are not free within two seconds, nothing changes and the deployment can
-- be run again.
SET LOCAL lock_timeout='2s';
--> statement-breakpoint
LOCK TABLE exports,login_sessions IN SHARE MODE;
--> statement-breakpoint
CREATE INDEX "export_expiry" ON "exports" USING btree ("expires_at") WHERE "exports"."revoked_at" is null;
--> statement-breakpoint
CREATE INDEX "login_expiry" ON "login_sessions" USING btree ("expires");
--> statement-breakpoint

-- ── How often a step failed, per region ──
-- Two regions can each have an account with the same company, and one of them works while the other does not. What the
-- version before this writes has no region. `closed`: nothing was sent, because the key does not open or the address is
-- not allowed any more.
ALTER TABLE admin.steps ADD COLUMN region text NOT NULL DEFAULT '' CHECK(region ~ '^([A-Z]{2}|unknown)?$'),
 ADD COLUMN closed boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE admin.steps DROP CONSTRAINT steps_pkey,ADD CONSTRAINT steps_pkey PRIMARY KEY(step,service,region);
--> statement-breakpoint
-- Somebody stopped this step in this region, or chose nobody for it. So nothing about it is broken.
CREATE FUNCTION admin.step_off(step text,region text) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM admin.routes t
  WHERE t.region=$2 AND t.step=CASE $1 WHEN 'speech' THEN 'speech' WHEN 'transcription' THEN 'hearing' ELSE 'reply' END
   AND NOT EXISTS(SELECT 1 FROM admin.providers p WHERE p.id=ANY(t.providers) AND p.live IS NOT NULL))
$$;
--> statement-breakpoint
-- As before (MOMO-US-414), and what was written down about a step that is off now goes at once. Turned on again with a new
-- key, it starts from nothing. If nothing else broke that step, the group hears no more of it: another region that works
-- is no reason to say that this one works again.
CREATE OR REPLACE FUNCTION admin.providers_changed() RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $$
 UPDATE admin.provider_revision SET n=n+1;
 SELECT pg_advisory_xact_lock(hashtextextended('admin.steps',0));
 SELECT pg_advisory_xact_lock(hashtextextended('admin.alerts',0));
 WITH gone AS (DELETE FROM admin.steps s WHERE admin.step_off(s.step,s.region) RETURNING s.step,s.failures)
  DELETE FROM admin.alerts a USING gone g WHERE a.item='step_'||g.step AND g.failures>=3
   AND NOT EXISTS(SELECT 1 FROM admin.steps s WHERE s.step=g.step AND s.failures>=3 AND NOT admin.step_off(s.step,s.region))
$$;
--> statement-breakpoint
-- `used` are the services that do this step in this region now. What another one left behind is over, so a new outage
-- counts from its own start. The same goes for what the other version wrote, before a deployment or after a rollback, and
-- for what the server wrote while it had no region. A model of our own is one for all regions: when it answers in one, it
-- works in the others too. A success after a success is written down once a minute at most. The lock keeps two calls from
-- waiting for each other.
CREATE FUNCTION note_step(step text,service text,fault text,region text,used text[]) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT pg_advisory_xact_lock(hashtextextended('admin.steps',0));
 DELETE FROM admin.steps s WHERE s.step=$1 AND (
  (s.region=$4 AND s.service<>ALL($5))
  OR (s.region='unknown' AND $4=admin.reported()->>'region')
  OR ((s.region='')<>($4='') AND (s.service=$2 OR s.service<>ALL($5)))
  OR ($3 IS NULL AND $2='own' AND s.service='own' AND s.region<>$4 AND s.failures>0));
 -- A call that had begun may end after somebody stopped the step.
 INSERT INTO admin.steps AS s(step,service,region,failures,fault,since,at)
  SELECT $1,$2,$4,($3 IS NOT NULL)::integer,$3,CASE WHEN $3 IS NOT NULL THEN clock_timestamp() END,clock_timestamp() WHERE NOT admin.step_off($1,$4)
 ON CONFLICT ON CONSTRAINT steps_pkey DO UPDATE SET failures=CASE WHEN $3 IS NULL THEN 0 ELSE s.failures+1 END,fault=$3,
  since=CASE WHEN $3 IS NOT NULL THEN coalesce(s.since,clock_timestamp()) END,at=clock_timestamp(),closed=false
  WHERE $3 IS NOT NULL OR s.failures>0 OR s.at<clock_timestamp()-interval '1 minute'
$$;
--> statement-breakpoint
-- Everything that is in use in this region and cannot be used, as [{step,service,used}]. No call says so, and none may come
-- to say that it is over. So whatever is no longer in the list works again.
CREATE FUNCTION note_closed(region text,found jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT pg_advisory_xact_lock(hashtextextended('admin.steps',0));
 UPDATE admin.steps s SET failures=0,fault=null,since=null,closed=false,at=clock_timestamp() WHERE s.region=$1 AND s.closed
  AND NOT EXISTS(SELECT 1 FROM jsonb_to_recordset($2) AS f(step text,service text) WHERE f.step=s.step AND f.service=s.service);
 SELECT public.note_step(f.step,f.service,'error',$1,f.used) FROM jsonb_to_recordset($2) AS f(step text,service text,used text[]);
 UPDATE admin.steps s SET closed=true FROM jsonb_to_recordset($2) AS f(step text,service text)
  WHERE s.region=$1 AND s.step=f.step AND s.service=f.service
$$;
--> statement-breakpoint
-- Only the version before this calls it that way.
CREATE OR REPLACE FUNCTION note_step(step text,service text,fault text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT public.note_step($1,$2,$3,'',null)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION note_step(text,text,text,text,text[]),note_closed(text,jsonb),admin.step_off(text,text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION note_step(text,text,text,text,text[]),note_closed(text,jsonb) TO momo_api;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION admin.step_health() RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.step,s.region,s.service),'[]'::jsonb) FROM admin.steps s
$$;
--> statement-breakpoint

-- ── Whether expired data goes ──
-- maintain_retention() runs every minute and does all of its work or none of it. So any one thing that is still here an
-- hour after it was due shows that it does not work. Each `min` reads one entry of an index, however much is kept.
CREATE FUNCTION admin.overdue() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce((SELECT min(t.received_at) FROM public.turns t WHERE t.state<>'removed')<now()-interval '90 days 1 hour',false)
  OR coalesce((SELECT min(e.expires_at) FROM public.exports e WHERE e.revoked_at IS NULL)<now()-interval '1 hour',false)
  OR coalesce((SELECT min(l.expires) FROM public.login_sessions l)<now()-interval '1 hour',false)
$$;
--> statement-breakpoint
-- As before, whether expired data goes, and how many regions there are. The server's own may not be set up in the console.
CREATE OR REPLACE FUNCTION admin.watch_numbers(key text,screen_seconds integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 RETURN jsonb_build_object('queue',public.queue_health(),'screening',public.screening_health(screen_seconds),'steps',admin.step_health(),
  'regions',(SELECT count(*) FROM (SELECT code FROM admin.regions UNION SELECT coalesce(admin.reported()->>'region','unknown')) r),
  'overdue',admin.overdue(),
  -- Of a deleted account nobody can answer any more.
  'answers',(SELECT count(*) FROM (
    SELECT c.user_id,c.due_at FROM public.complaints c WHERE c.state='received'
    UNION ALL SELECT f.user_id,f.created_at+interval '7 days' FROM public.reply_feedback f WHERE f.appeal AND f.answered_at IS NULL
   ) q JOIN public.accounts a ON a.user_id=q.user_id AND a.deleted_at IS NULL WHERE q.due_at<clock_timestamp()+interval '1 day'));
END $$;
--> statement-breakpoint
-- As before, for the status page (MOMO-US-506).
CREATE OR REPLACE FUNCTION admin.fault_state(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'any');
BEGIN
 RETURN jsonb_build_object('steps',admin.step_health(),'overdue',admin.overdue(),
  'faults',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.since,a.item),'[]'::jsonb) FROM admin.alerts a));
END $$;
--> statement-breakpoint
-- A console keeps what it finds until it sees that it is over, and it never looks at an item it does not know. So from now
-- on it names the ones it knows, and the version before this does not get to see the new one.
CREATE FUNCTION admin.alert_state(key text,items text[]) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 PERFORM pg_advisory_xact_lock(hashtextextended('admin.alerts',0));
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.since,a.item),'[]'::jsonb) FROM admin.alerts a WHERE a.item=ANY(items));
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION admin.alert_state(key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 PERFORM pg_advisory_xact_lock(hashtextextended('admin.alerts',0));
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.since,a.item),'[]'::jsonb) FROM admin.alerts a WHERE a.item<>'retention');
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION admin.overdue(),admin.alert_state(text,text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION admin.alert_state(text,text[]) TO momo_console;
--> statement-breakpoint
-- What comes after this in the same run waits as long as it always did.
SET LOCAL lock_timeout TO DEFAULT;
