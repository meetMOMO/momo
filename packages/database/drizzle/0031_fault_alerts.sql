-- Maintained by hand. Notices about faults for the people on duty, MOMO-US-412 (2026-12-31).
-- Only additions, so a program from before this still runs on the database after a rollback (MOMO-US-402).

-- How often in a row each step of a chat failed, and with which service. The ledger of calls cannot tell: it does not
-- know what our own speech recognition does, and there "nobody was reached" looks like "the user withdrew". One row per
-- step and service, so nothing in here is about anybody.
CREATE TABLE admin.steps (
 step text NOT NULL CHECK(step IN ('generation','review','speech','transcription')),
 service text NOT NULL CHECK(service ~ '^[a-z]{2,32}$'),
 failures integer NOT NULL,
 fault text CHECK(fault IN ('unreachable','timeout','indeterminate','error')),
 since timestamptz,at timestamptz NOT NULL,
 PRIMARY KEY(step,service),
 CHECK((failures=0)=(fault IS NULL) AND (failures=0)=(since IS NULL))
);
--> statement-breakpoint
-- A success after a success is written down once a minute at most.
CREATE FUNCTION note_step(step text,service text,fault text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 INSERT INTO admin.steps AS s VALUES($1,$2,($3 IS NOT NULL)::integer,$3,CASE WHEN $3 IS NOT NULL THEN clock_timestamp() END,clock_timestamp())
 ON CONFLICT ON CONSTRAINT steps_pkey DO UPDATE SET failures=CASE WHEN $3 IS NULL THEN 0 ELSE s.failures+1 END,fault=$3,
  since=CASE WHEN $3 IS NOT NULL THEN coalesce(s.since,clock_timestamp()) END,at=clock_timestamp()
  WHERE $3 IS NOT NULL OR s.failures>0 OR s.at<clock_timestamp()-interval '1 minute'
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION note_step(text,text,text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION note_step(text,text,text) TO momo_api;
--> statement-breakpoint
-- As before (MOMO-US-408), and how many checks in a row have failed by now. A share of all checks says nothing where only a
-- few people talk, and a failure that drops out of the window is no recovery.
CREATE OR REPLACE FUNCTION screening_health(window_seconds integer) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT jsonb_build_object(
  'total',count(*),
  'timeout',count(*) filter(where screen='fault:timeout'),
  'error',count(*) filter(where screen='fault:error'),
  'indeterminate',count(*) filter(where screen='fault:indeterminate'),
  'budget',count(*) filter(where screen='fault:budget'),
  'blocked',count(*) filter(where screen='fault:blocked'),
  'keywordOnly',count(*) filter(where screen like 'fault:%' and kind='crisis'),
  'other',count(*) filter(where kind='other'),
  'failing',count(*) filter(where received_at>coalesce(went_well,'-infinity')))
 FROM (SELECT screen,kind,received_at,max(received_at) filter(where screen not like 'fault:%') over () AS went_well
  FROM turns WHERE screen IS NOT NULL AND received_at > now() - make_interval(secs => greatest(window_seconds, 1))) checks
$$;
--> statement-breakpoint
CREATE FUNCTION admin.step_health() RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.step,s.service),'[]'::jsonb) FROM admin.steps s
$$;
--> statement-breakpoint
-- Every fault that lasts, until the group was told that it is over. `failed_at` is set while the last notice about it did
-- not arrive. `says` is the line of the notice. `calm_ms` is how long it was gone in between, before anyone was told.
CREATE TABLE admin.alerts (
 item text PRIMARY KEY CHECK(item ~ '^[a-z_]{2,32}$'),
 says text NOT NULL CHECK(char_length(says) BETWEEN 1 AND 200),
 since timestamptz NOT NULL,cleared_at timestamptz,calm_ms bigint NOT NULL DEFAULT 0,
 told_at timestamptz,failed_at timestamptz
);
--> statement-breakpoint
-- What the console looks at twice a minute without anybody being logged in. Numbers and codes only.
CREATE FUNCTION admin.watch_numbers(key text,screen_seconds integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 RETURN jsonb_build_object('queue',public.queue_health(),'screening',public.screening_health(screen_seconds),'steps',admin.step_health(),
  -- Of a deleted account nobody can answer any more.
  'answers',(SELECT count(*) FROM (
    SELECT c.user_id,c.due_at FROM public.complaints c WHERE c.state='received'
    UNION ALL SELECT f.user_id,f.created_at+interval '7 days' FROM public.reply_feedback f WHERE f.appeal AND f.answered_at IS NULL
   ) q JOIN public.accounts a ON a.user_id=q.user_id AND a.deleted_at IS NULL WHERE q.due_at<clock_timestamp()+interval '1 day'));
END $$;
--> statement-breakpoint
-- One console at a time. The lock lasts until the caller's transaction ends, so what one of them is about to send is
-- written down before another looks.
CREATE FUNCTION admin.alert_state(key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 PERFORM pg_advisory_xact_lock(hashtextextended('admin.alerts',0));
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.since,a.item),'[]'::jsonb) FROM admin.alerts a);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.keep_alerts(key text,state jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 DELETE FROM admin.alerts;
 INSERT INTO admin.alerts(item,says,since,cleared_at,calm_ms,told_at,failed_at)
  SELECT * FROM jsonb_to_recordset(state) AS x(item text,says text,since timestamptz,cleared_at timestamptz,calm_ms bigint,told_at timestamptz,failed_at timestamptz);
END $$;
--> statement-breakpoint
-- For the status page, whoever is signed in (MOMO-US-506).
CREATE FUNCTION admin.fault_state(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'any');
BEGIN
 RETURN jsonb_build_object('steps',admin.step_health(),'faults',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.since,a.item),'[]'::jsonb) FROM admin.alerts a));
END $$;
--> statement-breakpoint
-- As before, and the faults of the day the backup was made are not today's.
CREATE OR REPLACE FUNCTION admin.after_restore() RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 UPDATE admin.invitations SET revoked_at=clock_timestamp() WHERE revoked_at IS NULL;
 UPDATE admin.switches SET enabled=false,changed_at=clock_timestamp() WHERE enabled;
 -- Somebody disabled after the backup would be back. So everybody is out until a command lets them in one by one.
 UPDATE admin.operators SET disabled_at=clock_timestamp() WHERE disabled_at IS NULL;
 DELETE FROM admin.sessions;
 DELETE FROM admin.views;
 -- The same goes for a service that was stopped after the backup, maybe because it leaked. Nothing is sent to any that
 -- was set up in the console until somebody turns it on again.
 UPDATE admin.providers SET draft=coalesce(draft,live),was=live,live=null WHERE live IS NOT NULL;
 UPDATE admin.regions SET opened=false WHERE opened;
 PERFORM admin.providers_changed();
 UPDATE public.local_credentials SET temporary='used' WHERE temporary='issued';
 DELETE FROM admin.alerts;
 DELETE FROM admin.steps;
 PERFORM admin.command('restore',null,null);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION admin.step_health(),admin.watch_numbers(text,integer),admin.alert_state(text),admin.keep_alerts(text,jsonb),admin.fault_state(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION admin.watch_numbers(text,integer),admin.alert_state(text),admin.keep_alerts(text,jsonb),admin.fault_state(text) TO momo_console;
