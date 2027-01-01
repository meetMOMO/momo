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
-- As in 0019, and whether the person has deleted everything. The contact went with it, and that is not the same as never
-- having named one. A page from before this does not look at it.
CREATE OR REPLACE FUNCTION admin.read_case(token text,view uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty'); item uuid:=admin.view_subject(who,'contact',view)::uuid;
BEGIN
 RETURN (SELECT jsonb_build_object('case',item,'account',substr(s.user_id,7),'deleted',a.deleted_at IS NOT NULL,
   'contact',CASE WHEN r.contact_name IS NULL THEN null ELSE jsonb_build_object('name',r.contact_name,'phone',r.contact_phone) END,
   'notices',admin.case_notices(item)) FROM public.safety_cases s JOIN public.accounts a ON a.user_id=s.user_id
   LEFT JOIN public.registrations r ON r.user_id=s.user_id WHERE s.turn_id=item);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION admin.close_case(text,uuid,text,text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION admin.close_case(text,uuid,text,text) TO momo_console;
--> statement-breakpoint

-- ── What an administrator sees of a chat, MOMO-US-503 ──
-- As in 0019, but it takes the account's messages once. Asking for the last message of each conversation went through the
-- messages of everybody, from the newest back, until one fitted.
CREATE OR REPLACE FUNCTION admin.chat_conversations(token text,view uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE account text:=admin.chat_account(token,view);
BEGIN
 RETURN jsonb_build_object('account',substr(account,7),'conversations',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'created_at',c.created_at,
   'removed',c.revoked_at IS NOT NULL,'client',c.client,'turns',coalesce(t.turns,0),'last',t.last) ORDER BY c.created_at DESC,c.id),'[]'::jsonb)
  FROM public.conversations c
  LEFT JOIN (SELECT m.conversation_id,count(*) AS turns,max(m.received_at) AS last FROM public.turns m WHERE m.user_id=account GROUP BY m.conversation_id) t
   ON t.conversation_id=c.id
  WHERE c.user_id=account));
END $$;
--> statement-breakpoint
-- As in 0019, but the calls of a message are found by the names they are stored under, for which there is an index. It read
-- every call of the account for each message. The check before a message is stored under its conversation, so it was never
-- among them. The others begin with the message and a slash, and 0 is what comes after a slash.
CREATE OR REPLACE FUNCTION admin.chat_turns(token text,view uuid,conversation uuid,older_than integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE account text:=admin.chat_account(token,view);
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(CASE WHEN x.gone THEN jsonb_build_object('no',x.source_no,'at',x.received_at,'removed',true) ELSE jsonb_build_object(
   'no',x.source_no,'at',x.received_at,'removed',false,'input',x.input,'reply',x.reply,'committed_at',x.committed_at,'state',x.state,'kind',x.kind,
   'screen',x.screen,'screen_keyword',x.screen_keyword,'screen_version',x.screen_version,
   'intent',x.intent,'intent_source',x.intent_source,'intent_confidence',x.intent_confidence,'intent_conflict',x.intent_conflict,'intent_ms',x.intent_ms,
   'timings',x.timings,'tone',x.reply_tone,'persona',x.persona,'policy',x.policy,'build',x.build,'model',x.model,
   'case_reason',(SELECT s.reason FROM public.safety_cases s WHERE s.turn_id=x.id),
   'calls',(SELECT coalesce(jsonb_agg(jsonb_build_object('step',c.purpose,'model',c.version,'outcome',c.outcome,'at',c.reserved_at,
     'input_tokens',c.input_tokens,'output_tokens',c.output_tokens,'characters',c.characters) ORDER BY c.reserved_at,c.id),'[]'::jsonb)
    FROM (SELECT a.* FROM public.call_attempts a WHERE a.user_id=account AND a.operation='screen/'||x.conversation_id||'/'||x.client_message_id
     UNION ALL SELECT a.* FROM public.call_attempts a WHERE a.user_id=account AND a.operation>=x.id||'/' AND a.operation<x.id||'0') c)
   ) END ORDER BY x.source_no DESC),'[]'::jsonb)
  FROM (SELECT t.*,(t.state='removed' OR t.removed_at IS NOT NULL OR c.revoked_at IS NOT NULL OR t.received_at<=now()-interval '90 days') AS gone
   FROM public.turns t JOIN public.conversations c ON c.id=t.conversation_id
   WHERE t.user_id=account AND t.conversation_id=conversation AND (older_than IS NULL OR t.source_no<older_than)
   ORDER BY t.source_no DESC LIMIT 30) x);
END $$;
--> statement-breakpoint
-- What comes after this in the same run waits as long as it always did.
SET LOCAL lock_timeout TO DEFAULT;
