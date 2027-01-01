-- People who wait and nobody on duty knows, MOMO-US-412 and 505 (2027-01-01): messages that get no reply, and complaints that
-- just came in. A program from before this still runs on the database after a rollback (MOMO-US-402).
--
-- Messages are written all the time. If the table is not free within two seconds, nothing changes and the deployment can be
-- run again. The column needs no work on the rows that are there.
SET LOCAL lock_timeout='2s';
--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "failures" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint

-- ── Messages without a reply ──
-- How many there are, and for how many seconds the oldest has waited. Only those the chat service has to answer, as in
-- ready_turn_users(). Behind a paused message the user decides first. Where replies were stopped on purpose, an ordinary
-- message only gets a notice. Help goes out all the same. The index `turn_order` holds only messages that are not done, so
-- this costs the same however many were ever sent.
CREATE FUNCTION admin.unanswered() RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('waiting',count(*),'oldest',coalesce(extract(epoch FROM now()-min(t.received_at)),0))
  FROM public.turns t
  JOIN public.accounts a ON a.user_id=t.user_id AND a.deleted_at IS NULL AND a.disabled_at IS NULL AND a.data_version=t.data_version
  JOIN public.conversations c ON c.id=t.conversation_id AND c.revoked_at IS NULL
  WHERE t.state IN ('queued','processing') AND public.channel_available('text')
   AND (t.kind<>'normal' OR (a.suspended_at IS NULL AND public.channel_available('replies')
    AND NOT EXISTS(SELECT 1 FROM public.turns p WHERE p.user_id=t.user_id AND p.conversation_id=t.conversation_id
     AND p.source_no<t.source_no AND p.kind='normal' AND p.state='paused')))
$$;
--> statement-breakpoint

-- ── Complaints that came in ──
-- What the group was told, or could not be told. One that is not in here is new. Only numbers of complaints, and only
-- while nobody has answered them.
CREATE TABLE admin.complaint_notices (id uuid PRIMARY KEY,told_at timestamptz,failed_at timestamptz);
--> statement-breakpoint
-- Every complaint and appeal without an answer (MOMO-US-505). Of a deleted account nobody can answer any more.
CREATE FUNCTION admin.open_complaints() RETURNS TABLE(id uuid,kind text,created_at timestamptz,due_at timestamptz) LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT q.id,q.kind,q.created_at,q.due_at FROM (
   SELECT c.id,c.user_id,c.kind,c.created_at,c.due_at FROM public.complaints c WHERE c.state='received'
   UNION ALL SELECT f.id,f.user_id,'appeal',f.created_at,f.created_at+interval '7 days' FROM public.reply_feedback f WHERE f.appeal AND f.answered_at IS NULL
  ) q JOIN public.accounts a ON a.user_id=q.user_id AND a.deleted_at IS NULL
$$;
--> statement-breakpoint
-- One console at a time, as with alert_state(). What it is about to send is written down before another looks.
CREATE FUNCTION admin.complaint_state(key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 PERFORM pg_advisory_xact_lock(hashtextextended('admin.complaint_notices',0));
 DELETE FROM admin.complaint_notices n WHERE NOT EXISTS(SELECT 1 FROM admin.open_complaints() o WHERE o.id=n.id);
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(o)||jsonb_build_object('told_at',n.told_at,'failed_at',n.failed_at) ORDER BY o.due_at,o.id),'[]'::jsonb)
  FROM admin.open_complaints() o LEFT JOIN admin.complaint_notices n ON n.id=o.id);
END $$;
--> statement-breakpoint
-- `failed_at` is set before a notice goes out, and `told_at` takes its place once it arrived. One that was withdrawn or
-- answered meanwhile goes at the next look.
CREATE FUNCTION admin.note_complaints(key text,items text[],arrived boolean,at timestamptz) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 INSERT INTO admin.complaint_notices(id,told_at,failed_at) SELECT i::uuid,CASE WHEN arrived THEN at END,CASE WHEN NOT arrived THEN at END FROM unnest(items) i
  ON CONFLICT (id) DO UPDATE SET told_at=excluded.told_at,failed_at=excluded.failed_at;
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
