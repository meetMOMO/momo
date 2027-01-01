-- What the person on duty sees of the crisis cases, the appeals and the accounts, MOMO-US-504 to 506 (2027-01-01). Only
-- functions. Each keeps its name and its rights, and an answer only gains fields, so a program from before this still runs
-- on the database after a rollback (MOMO-US-402).

-- ── How many cases wait for somebody, MOMO-US-506 ──
-- As before, except for the cases. Only those the group was not told about counted, so the status page said that nothing
-- waits while nobody had taken a case. And one that somebody had taken counted until it was closed. A notice that arrived
-- says nothing about who read it: now every open case counts that is a minute old and that nobody has taken.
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
 'escalations',(select count(*) from safety_cases s where s.status<>'reviewed' and s.created_at<now()-interval '1 minute'
   and not exists(select 1 from admin.claims c where c.case_id=s.turn_id and c.claimed_at is not null)))
 FROM outbox WHERE state<>'done'
$$;
--> statement-breakpoint

-- ── In which order the cases stand, MOMO-US-504 ──
-- As in 0038, but a new case that the group was told about no longer stands below all those that somebody has taken, where
-- it was off the screen of a phone. First what nobody was told about or what nobody took after everybody was, then the
-- others that nobody has taken, then one's own, then those of somebody else. Within each the one that waits longest.
CREATE OR REPLACE FUNCTION admin.cases(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET jit=off AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(y)-'place' ORDER BY y.closed,y.place,y.at),'[]'::jsonb) FROM (
  SELECT x.*,CASE WHEN x.closed THEN 0 WHEN x.claimed_at IS NULL THEN CASE WHEN x.unattended OR NOT x.notified THEN 0 ELSE 1 END WHEN x.mine THEN 2 ELSE 3 END AS place FROM (
   SELECT s.turn_id AS "case",s.created_at AS at,s.reason,s.region,s.status='reviewed' AS closed,
    EXISTS(SELECT 1 FROM public.escalation_attempts e WHERE e.user_id=s.user_id AND e.turn_id=s.turn_id AND e.outcome='accepted') AS notified,
    c.unattended_at IS NOT NULL AND c.claimed_at IS NULL AS unattended,c.operator_name AS claimed_by,c.claimed_at,coalesce(c.operator_id=who.id,false) AS mine,
    d.disposition,d.contact,d.reviewed_at,(SELECT o.name FROM admin.operators o WHERE o.id=d.reviewer) AS reviewed_by
   FROM (SELECT o.* FROM public.safety_cases o WHERE o.status<>'reviewed'
    UNION ALL (SELECT o.* FROM public.safety_cases o JOIN safety_ops.dispositions r ON r.case_id=o.turn_id
     WHERE o.status='reviewed' AND r.reviewed_at>clock_timestamp()-interval '30 days' ORDER BY r.reviewed_at DESC LIMIT 200)) s
   LEFT JOIN admin.claims c ON c.case_id=s.turn_id LEFT JOIN safety_ops.dispositions d ON d.case_id=s.turn_id) x) y);
END $$;
--> statement-breakpoint

-- ── When the answer to a step got lost, MOMO-US-504 and 502 ──
-- Whoever has the case already and asks again gets what they wanted, and it is written down once. Only somebody else is
-- refused. The case is locked first, so two of them never both get it.
CREATE OR REPLACE FUNCTION admin.claim_case(token text,item uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN
 PERFORM 1 FROM public.safety_cases s WHERE s.turn_id=item AND s.status<>'reviewed' FOR UPDATE;
 IF NOT FOUND THEN PERFORM admin.refuse(404,'no open case'); END IF;
 IF EXISTS(SELECT 1 FROM admin.claims c WHERE c.case_id=item AND c.operator_id=who.id AND c.claimed_at IS NOT NULL) THEN RETURN; END IF;
 INSERT INTO admin.claims AS c(case_id,operator_id,operator_name,claimed_at) VALUES(item,who.id,who.name,clock_timestamp())
  ON CONFLICT (case_id) DO UPDATE SET operator_id=excluded.operator_id,operator_name=excluded.operator_name,claimed_at=excluded.claimed_at WHERE c.claimed_at IS NULL;
 IF NOT FOUND THEN PERFORM admin.refuse(409,'already taken'); END IF;
 PERFORM admin.note(who,'case_claim',item::text,null,null);
END $$;
--> statement-breakpoint
-- As in 0028, and whether a temporary password waits for its one use. Nobody may have seen it, and then it takes another.
CREATE OR REPLACE FUNCTION admin.accounts(token text,search text,skip integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); wanted text:=lower(btrim(coalesce(search,'')));
BEGIN
 RETURN (WITH found AS (
  SELECT a.user_id,a.created_at,a.last_input,a.disabled_at,a.deleted_at,a.minor_at,a.suspended_at FROM public.accounts a
   WHERE starts_with(a.user_id,'local:') AND strpos(substr(a.user_id,7),wanted)>0
 ) SELECT jsonb_build_object('total',(SELECT count(*) FROM found),'accounts',coalesce((SELECT jsonb_agg(jsonb_build_object(
   'account',substr(f.user_id,7),'created_at',f.created_at,'last_input',f.last_input,'disabled',f.disabled_at IS NOT NULL,'minor',f.minor_at IS NOT NULL,'suspended',f.suspended_at IS NOT NULL,
   'apple',EXISTS(SELECT 1 FROM public.apple_identities i WHERE i.user_id=f.user_id),
   'temporary',EXISTS(SELECT 1 FROM public.local_credentials l WHERE l.user_id=f.user_id AND l.temporary='issued'),
   'deleted',f.deleted_at IS NOT NULL,'agreed',admin.agreed(f.user_id),
   'logins',(SELECT count(*) FROM public.login_sessions s WHERE s.user_id=f.user_id AND s.expires>clock_timestamp())
   ) ORDER BY f.created_at DESC NULLS LAST,f.user_id)
  FROM (SELECT * FROM found ORDER BY created_at DESC NULLS LAST,user_id OFFSET greatest(coalesce(skip,0),0) LIMIT 50) f),'[]'::jsonb)));
END $$;
