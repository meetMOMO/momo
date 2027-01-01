-- What the person on duty did about the emergency contact, MOMO-US-504 (2027-01-01). One of three fixed answers next to the
-- result of the case. Never a name, a number or a sentence. A program from before this still runs on the database after a
-- rollback (MOMO-US-402).
--
-- If the table is not free within two seconds, nothing changes and the deployment can be run again. The table has one row
-- for each closed case.
SET LOCAL lock_timeout='2s';
--> statement-breakpoint
-- Empty for the cases closed before this, and for those the operator closes by command.
ALTER TABLE safety_ops.dispositions ADD COLUMN contact text CHECK (contact IN ('reached','not_reached','not_tried'));
--> statement-breakpoint
CREATE FUNCTION admin.close_case(token text,item uuid,decision text,reached text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty'); protocol text; proof uuid:=gen_random_uuid();
BEGIN
 IF decision IS NULL OR decision NOT IN ('handoff_confirmed','reviewed_no_contact','false_positive') THEN PERFORM admin.refuse(400,'unknown decision'); END IF;
 IF reached NOT IN ('reached','not_reached','not_tried') THEN PERFORM admin.refuse(400,'unknown answer about the contact'); END IF;
 SELECT s.protocol INTO protocol FROM public.safety_cases s JOIN admin.claims c ON c.case_id=s.turn_id AND c.claimed_at IS NOT NULL
  WHERE s.turn_id=item AND s.status<>'reviewed' AND (c.operator_id=who.id OR who.role='admin') FOR UPDATE OF s;
 IF NOT FOUND THEN PERFORM admin.refuse(409,'not open, or taken by somebody else'); END IF;
 UPDATE public.safety_cases s SET status='needs_review' WHERE s.turn_id=item AND s.status='pending';
 IF NOT safety_ops.record_disposition(item,protocol,who.id,decision,proof) THEN PERFORM admin.refuse(409,'already closed'); END IF;
 UPDATE safety_ops.dispositions d SET contact=reached WHERE d.case_id=item;
 PERFORM admin.note(who,'case_close',item::text,null,jsonb_strip_nulls(jsonb_build_object('decision',decision,'contact',reached,'evidence',proof)));
END $$;
--> statement-breakpoint
-- Only a console from before this asks without the answer. It closes the case as it did.
CREATE OR REPLACE FUNCTION admin.close_case(token text,item uuid,decision text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT admin.close_case(token,item,decision,null)
$$;
--> statement-breakpoint
-- As in 0019, with the answer.
CREATE OR REPLACE FUNCTION admin.cases(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x)-'urgent' ORDER BY x.closed,x.urgent DESC,x.at),'[]'::jsonb) FROM (
  SELECT s.turn_id AS "case",s.created_at AS at,s.reason,s.region,s.status='reviewed' AS closed,
   EXISTS(SELECT 1 FROM public.escalation_attempts e WHERE e.turn_id=s.turn_id AND e.outcome='accepted') AS notified,
   c.unattended_at IS NOT NULL AND c.claimed_at IS NULL AS unattended,c.operator_name AS claimed_by,c.claimed_at,coalesce(c.operator_id=who.id,false) AS mine,
   d.disposition,d.contact,d.reviewed_at,(SELECT o.name FROM admin.operators o WHERE o.id=d.reviewer) AS reviewed_by,
   c.claimed_at IS NULL AND (c.unattended_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.escalation_attempts e WHERE e.turn_id=s.turn_id AND e.outcome='accepted')) AS urgent
  FROM public.safety_cases s LEFT JOIN admin.claims c ON c.case_id=s.turn_id LEFT JOIN safety_ops.dispositions d ON d.case_id=s.turn_id
  WHERE s.status<>'reviewed' OR d.reviewed_at>clock_timestamp()-interval '30 days'
  ORDER BY s.created_at DESC LIMIT 200) x);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION admin.close_case(text,uuid,text,text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION admin.close_case(text,uuid,text,text) TO momo_console;
--> statement-breakpoint
-- What comes after this in the same run waits as long as it always did.
SET LOCAL lock_timeout TO DEFAULT;
