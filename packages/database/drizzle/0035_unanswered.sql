-- People who wait and nobody on duty knows, MOMO-US-412 and 505 (2027-01-01): messages that get no reply, and complaints that
-- just came in. A program from before this still runs on the database after a rollback (MOMO-US-402).
--
-- Messages are written all the time. If the table is not free within two seconds, nothing changes and the deployment can be
-- run again. The columns need no work on the rows that are there.
SET LOCAL lock_timeout='2s';
--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "failures" integer DEFAULT 0 NOT NULL, ADD COLUMN "failed_at" timestamp with time zone;
--> statement-breakpoint

-- ── Messages without a reply ──
-- `waiting`: how many there are, and for how many seconds the oldest has waited. Only those the chat service has to answer,
-- as in ready_turn_users(). Behind a paused message the user decides first. Where replies were stopped on purpose, an
-- ordinary message only gets a notice. Help goes out all the same.
-- `lost`: those that ended without a reply after an error nobody expected. Once a paid model was asked, that is over in
-- about two minutes, and nobody would see them wait. Whoever got another reply since is not counted.
-- Messages that are not done have the index `turn_order`, and what was stored lately `turn_committed`. So this costs the
-- same however many were ever sent.
CREATE FUNCTION admin.unanswered() RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 WITH paused AS MATERIALIZED (
   SELECT p.conversation_id,min(p.source_no) AS source_no FROM public.turns p WHERE p.state='paused' AND p.kind='normal' GROUP BY p.conversation_id
  ),waiting AS (
   SELECT count(*) AS n,min(t.received_at) AS since FROM public.turns t
    JOIN public.accounts a ON a.user_id=t.user_id AND a.deleted_at IS NULL AND a.disabled_at IS NULL AND a.data_version=t.data_version
    JOIN public.conversations c ON c.id=t.conversation_id AND c.revoked_at IS NULL
    LEFT JOIN paused p ON p.conversation_id=t.conversation_id AND p.source_no<t.source_no
    WHERE t.state IN ('queued','processing') AND (SELECT public.channel_available('text'))
     AND (t.kind<>'normal' OR (a.suspended_at IS NULL AND (SELECT public.channel_available('replies')) AND p.source_no IS NULL))
  ),lost AS (
   SELECT count(*) AS n,min(t.received_at) AS since FROM public.turns t
    JOIN public.accounts a ON a.user_id=t.user_id AND a.deleted_at IS NULL AND a.disabled_at IS NULL
    WHERE t.committed_at>now()-interval '15 minutes' AND t.failed_at IS NOT NULL AND t.state='committed' AND t.kind IN ('safe','fault')
     AND NOT EXISTS(SELECT 1 FROM public.turns n WHERE n.user_id=t.user_id AND n.source_no>t.source_no AND n.state='committed' AND n.kind='normal')
  )
  SELECT jsonb_build_object('waiting',w.n,'oldest',coalesce(extract(epoch FROM now()-w.since),0),
   'lost',l.n,'lostOldest',coalesce(extract(epoch FROM now()-l.since),0)) FROM waiting w,lost l
$$;
--> statement-breakpoint

-- ── Complaints that came in ──
-- What the group was told, or could not be told. One that is not in here is new. Kept until it is answered or withdrawn.
-- `appellant`: whose appeal on a reply it is. Anybody can make and withdraw those as often as they like, so the group hears
-- of one per person and hour, and one that is gone is still remembered for that hour.
CREATE TABLE admin.complaint_notices (id uuid PRIMARY KEY,appellant text,told_at timestamptz,failed_at timestamptz);
--> statement-breakpoint
-- Every complaint and appeal without an answer (MOMO-US-505). Of a deleted account nobody can answer any more.
CREATE FUNCTION admin.open_complaints() RETURNS TABLE(id uuid,kind text,appellant text,created_at timestamptz,due_at timestamptz) LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT q.id,q.kind,q.appellant,q.created_at,q.due_at FROM (
   SELECT c.id,c.user_id,c.kind,NULL::text AS appellant,c.created_at,c.due_at FROM public.complaints c WHERE c.state='received'
   UNION ALL SELECT f.id,f.user_id,'appeal',f.user_id,f.created_at,f.created_at+interval '7 days' FROM public.reply_feedback f WHERE f.appeal AND f.answered_at IS NULL
  ) q JOIN public.accounts a ON a.user_id=q.user_id AND a.deleted_at IS NULL
$$;
--> statement-breakpoint
-- One console at a time, as with alert_state(). What it is about to send is written down before another looks. `heard_at`:
-- when the group last heard of an appeal by the same person. The person is not in the answer.
CREATE FUNCTION admin.complaint_state(key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE found jsonb;
BEGIN
 PERFORM admin.service(key);
 PERFORM pg_advisory_xact_lock(hashtextextended('admin.complaint_notices',0));
 WITH filed AS MATERIALIZED (SELECT * FROM admin.open_complaints()),
  gone AS (DELETE FROM admin.complaint_notices n WHERE NOT EXISTS(SELECT 1 FROM filed f WHERE f.id=n.id) AND NOT coalesce(
    n.told_at>now()-interval '1 hour' AND EXISTS(SELECT 1 FROM public.accounts a WHERE a.user_id=n.appellant AND a.deleted_at IS NULL),false))
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',f.id,'kind',f.kind,'created_at',f.created_at,'due_at',f.due_at,'told_at',n.told_at,'failed_at',n.failed_at,
    'heard_at',(SELECT max(o.told_at) FROM admin.complaint_notices o WHERE o.appellant=f.appellant)) ORDER BY f.due_at,f.id),'[]'::jsonb)
   INTO found FROM filed f LEFT JOIN admin.complaint_notices n ON n.id=f.id;
 RETURN found;
END $$;
--> statement-breakpoint
-- `failed_at` is set before a notice goes out, and `told_at` takes its place once it arrived.
CREATE FUNCTION admin.note_complaints(key text,items text[],arrived boolean,at timestamptz) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 PERFORM pg_advisory_xact_lock(hashtextextended('admin.complaint_notices',0));
 IF arrived THEN UPDATE admin.complaint_notices n SET told_at=at,failed_at=NULL WHERE n.id=ANY(items::uuid[]);
 ELSE INSERT INTO admin.complaint_notices(id,appellant,failed_at) SELECT o.id,o.appellant,at FROM admin.open_complaints() o WHERE o.id=ANY(items::uuid[])
  ON CONFLICT (id) DO UPDATE SET failed_at=excluded.failed_at;
 END IF;
END $$;
--> statement-breakpoint

-- ── What the console looks at ──
-- As before (0034), and the messages without a reply.
CREATE OR REPLACE FUNCTION admin.watch_numbers(key text,screen_seconds integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 RETURN jsonb_build_object('queue',public.queue_health(),'screening',public.screening_health(screen_seconds),'steps',admin.step_health(),
  'regions',(SELECT count(*) FROM (SELECT code FROM admin.regions UNION SELECT coalesce(admin.reported()->>'region','unknown')) r),
  'overdue',admin.overdue(),'unanswered',admin.unanswered(),
  'answers',(SELECT count(*) FROM admin.open_complaints() o WHERE o.due_at<clock_timestamp()+interval '1 day'));
END $$;
--> statement-breakpoint
-- As before, for the status page (MOMO-US-506).
CREATE OR REPLACE FUNCTION admin.fault_state(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'any');
BEGIN
 RETURN jsonb_build_object('steps',admin.step_health(),'overdue',admin.overdue(),'unanswered',admin.unanswered(),
  'faults',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.since,a.item),'[]'::jsonb) FROM admin.alerts a));
END $$;
--> statement-breakpoint
-- Only a console from before 0034 asks without the names it knows. It would keep an item that is not one of them for ever.
CREATE OR REPLACE FUNCTION admin.alert_state(key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 PERFORM pg_advisory_xact_lock(hashtextextended('admin.alerts',0));
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.since,a.item),'[]'::jsonb) FROM admin.alerts a WHERE a.item NOT IN ('retention','unanswered','disk'));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION admin.unanswered(),admin.open_complaints(),admin.complaint_state(text),admin.note_complaints(text,text[],boolean,timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION admin.complaint_state(text),admin.note_complaints(text,text[],boolean,timestamptz) TO momo_console;
--> statement-breakpoint
-- What comes after this in the same run waits as long as it always did.
SET LOCAL lock_timeout TO DEFAULT;
