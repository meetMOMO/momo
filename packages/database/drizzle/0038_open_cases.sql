-- Every open crisis case is on the list, MOMO-US-504 (2027-01-01). Only a function, and its answer looks as before, so a
-- program from before this still runs on the database after a rollback (MOMO-US-402).
--
-- It took the newest 200 first and put the urgent ones on top afterwards. Every crisis message is a case, and those closed
-- within 30 days counted too, so an older case could be missing from the list while nobody had taken it. Now only the
-- closed ones have an end: the 200 that were closed last. The order stays.
--
-- There can be thousands now, and the console gives up after two seconds. The account goes with the message, because the
-- index on the notices begins with it. Compiling the query took longer than running it, so that is off.
CREATE OR REPLACE FUNCTION admin.cases(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET jit=off AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x)-'urgent' ORDER BY x.closed,x.urgent DESC,x.at),'[]'::jsonb) FROM (
  SELECT s.turn_id AS "case",s.created_at AS at,s.reason,s.region,s.status='reviewed' AS closed,
   EXISTS(SELECT 1 FROM public.escalation_attempts e WHERE e.user_id=s.user_id AND e.turn_id=s.turn_id AND e.outcome='accepted') AS notified,
   c.unattended_at IS NOT NULL AND c.claimed_at IS NULL AS unattended,c.operator_name AS claimed_by,c.claimed_at,coalesce(c.operator_id=who.id,false) AS mine,
   d.disposition,d.contact,d.reviewed_at,(SELECT o.name FROM admin.operators o WHERE o.id=d.reviewer) AS reviewed_by,
   c.claimed_at IS NULL AND (c.unattended_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.escalation_attempts e WHERE e.user_id=s.user_id AND e.turn_id=s.turn_id AND e.outcome='accepted')) AS urgent
  FROM (SELECT o.* FROM public.safety_cases o WHERE o.status<>'reviewed'
   UNION ALL (SELECT o.* FROM public.safety_cases o JOIN safety_ops.dispositions r ON r.case_id=o.turn_id
    WHERE o.status='reviewed' AND r.reviewed_at>clock_timestamp()-interval '30 days' ORDER BY r.reviewed_at DESC LIMIT 200)) s
  LEFT JOIN admin.claims c ON c.case_id=s.turn_id LEFT JOIN safety_ops.dispositions d ON d.case_id=s.turn_id) x);
END $$;
