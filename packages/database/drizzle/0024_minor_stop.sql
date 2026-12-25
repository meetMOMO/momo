ALTER TABLE "complaints" DROP CONSTRAINT "complaints_category";--> statement-breakpoint
ALTER TABLE "turns" DROP CONSTRAINT "valid_kind";--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "minor_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_category" CHECK ("complaints"."category" in ('content','identity','privacy','account','age','other'));--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "valid_kind" CHECK ("turns"."kind" in ('normal','crisis','safe','other','fault','minor'));
--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. Someone says in a chat that they are under 18, MOMO-US-013 AC6 (2026-12-25).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- A backup may be older than the stop, or than the answer that ended it. The register says which holds, never why.
CREATE OR REPLACE FUNCTION recovery.capture() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE entry text; n bigint; hash text; item record;
BEGIN
 IF TG_TABLE_NAME='deletions' THEN
  entry := jsonb_build_object('op','erase','data',to_jsonb(NEW))::text;
 ELSIF TG_TABLE_NAME='memory_items' THEN
  IF TG_OP='DELETE' THEN item := OLD; ELSE item := NEW; END IF;
  entry := jsonb_build_object('op','corrected','data',jsonb_build_object('user_id',item.user_id,
   'item',CASE item.kind WHEN 'correction' THEN item.subject_id ELSE item.id END,'revision',item.revision,
   'state',CASE WHEN TG_OP='DELETE' OR item.kind IN ('correction','fact') THEN 'gone' WHEN item.state='held' THEN 'held' ELSE 'used' END))::text;
 ELSIF TG_TABLE_NAME='conversations' THEN
  entry := jsonb_build_object('op','revoke','data',jsonb_build_object('user_id',NEW.user_id,'id',NEW.id))::text;
 ELSIF TG_TABLE_NAME='relations' THEN
  entry := jsonb_build_object('op','agent-color','data',jsonb_build_object(
   'user_id',NEW.user_id,'agent_version',NEW.agent_version,
   'profile',jsonb_strip_nulls(jsonb_build_object(
    'favoriteColor',NEW.agent_profile->'favoriteColor',
    'companionFavoriteColor',NEW.agent_profile->'companionFavoriteColor',
    'companionFavoriteColorSource',NEW.agent_profile->'companionFavoriteColorSource'))))::text;
 ELSIF TG_TABLE_NAME='local_credentials' THEN
  entry := jsonb_build_object('op','credential','data',jsonb_build_object('user_id',NEW.user_id,
   'version',NEW.version,'recovery_version',NEW.recovery_version))::text;
 ELSIF TG_NAME='record_minor' THEN
  entry := jsonb_build_object('op','minor','data',jsonb_build_object('user_id',NEW.user_id,'minor_at',NEW.minor_at))::text;
 ELSIF TG_NAME='record_disabled' THEN
  entry := jsonb_build_object('op','disabled','data',jsonb_build_object('user_id',NEW.user_id,'disabled_at',NEW.disabled_at))::text;
 ELSE
  entry := jsonb_build_object('op','access','data',jsonb_build_object('user_id',NEW.user_id,
    'memory',NEW.memory,'memory_version',NEW.memory_version,'paused_at',NEW.paused_at,
    'speech',NEW.speech,'speech_target',NEW.speech_target,'speech_version',NEW.speech_version,
    'greeting',NEW.greeting,
    'greeting_version',NEW.greeting_version,'deleted_at',NEW.deleted_at))::text;
 END IF;
 UPDATE recovery.head SET seq=seq+1,digest=encode(sha256(convert_to(digest||':'||(seq+1)::text||':'||entry,'UTF8')),'hex')
 RETURNING seq,digest INTO STRICT n,hash;
 INSERT INTO recovery.journal VALUES(n,entry,hash);
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER record_minor AFTER UPDATE OF minor_at ON accounts FOR EACH ROW
 WHEN (OLD.minor_at IS DISTINCT FROM NEW.minor_at) EXECUTE FUNCTION recovery.capture();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION admin.accounts(token text,search text,skip integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); wanted text:=lower(btrim(coalesce(search,'')));
BEGIN
 RETURN (WITH found AS (
  SELECT a.user_id,a.created_at,a.last_input,a.disabled_at,a.deleted_at,a.minor_at FROM public.accounts a
   WHERE starts_with(a.user_id,'local:') AND strpos(substr(a.user_id,7),wanted)>0
 ) SELECT jsonb_build_object('total',(SELECT count(*) FROM found),'accounts',coalesce((SELECT jsonb_agg(jsonb_build_object(
   'account',substr(f.user_id,7),'created_at',f.created_at,'last_input',f.last_input,'disabled',f.disabled_at IS NOT NULL,'minor',f.minor_at IS NOT NULL,
   'deleted',f.deleted_at IS NOT NULL,'agreed',admin.agreed(f.user_id),
   'logins',(SELECT count(*) FROM public.login_sessions s WHERE s.user_id=f.user_id AND s.expires>clock_timestamp())
   ) ORDER BY f.created_at DESC NULLS LAST,f.user_id)
  FROM (SELECT * FROM found ORDER BY created_at DESC NULLS LAST,user_id OFFSET greatest(coalesce(skip,0),0) LIMIT 50) f),'[]'::jsonb)));
END $$;
--> statement-breakpoint
-- An appeal about the replies that are stopped now. One from before they stopped again decides nothing.
CREATE FUNCTION admin.about_stop(c public.complaints) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT c.category='age' AND c.state='received'
  AND EXISTS(SELECT 1 FROM public.accounts a WHERE a.user_id=c.user_id AND a.deleted_at IS NULL AND a.minor_at<=c.created_at)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION admin.complaint_queue(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('overdue',x.answered_at IS NULL AND x.due_at<clock_timestamp()) ORDER BY x.answered_at IS NOT NULL,x.due_at,x.id),'[]'::jsonb) FROM (
  SELECT * FROM (
   SELECT 'complaint' AS source,c.id,substr(c.user_id,7) AS account,c.kind,c.category,c.body AS text,c.created_at,c.due_at,c.answer,c.answered_at,
     (SELECT o.name FROM admin.operators o WHERE o.id=c.answered_by) AS answered_by,admin.about_stop(c) AS stopped FROM public.complaints c WHERE c.state='received' OR c.answered_at>clock_timestamp()-interval '30 days'
   UNION ALL
   SELECT 'notice',f.id,substr(f.user_id,7),'appeal','content',null,f.created_at,f.created_at+interval '7 days',f.answer,f.answered_at,
     (SELECT o.name FROM admin.operators o WHERE o.id=f.answered_by),false FROM public.reply_feedback f WHERE f.appeal AND (f.answered_at IS NULL OR f.answered_at>clock_timestamp()-interval '30 days')
  ) q ORDER BY q.answered_at IS NOT NULL,q.due_at LIMIT 200) x);
END $$;
--> statement-breakpoint
DROP FUNCTION admin.answer_complaint(text,text,uuid,text);
--> statement-breakpoint
-- Whoever answers such an appeal also says whether the replies start again. Nothing else starts them.
CREATE FUNCTION admin.answer_complaint(token text,origin text,item uuid,reply text,resume boolean DEFAULT null) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty'); words text:=btrim(coalesce(reply,'')); account text; done timestamptz; stopped boolean:=false;
BEGIN
 IF char_length(words) NOT BETWEEN 1 AND 2000 THEN PERFORM admin.refuse(400,'an answer is needed'); END IF;
 IF origin='complaint' THEN SELECT c.user_id INTO account FROM public.complaints c WHERE c.id=item;
 ELSIF origin='notice' THEN SELECT f.user_id INTO account FROM public.reply_feedback f WHERE f.id=item AND f.appeal;
 ELSE PERFORM admin.refuse(400,'unknown kind'); END IF;
 -- The user can withdraw an appeal until the moment it is answered. Their account row decides who is first.
 IF account IS NULL OR NOT EXISTS(SELECT 1 FROM public.accounts a WHERE a.user_id=account AND a.deleted_at IS NULL FOR UPDATE) THEN PERFORM admin.refuse(410,'withdrawn'); END IF;
 IF origin='complaint' THEN
  SELECT admin.about_stop(c) INTO stopped FROM public.complaints c WHERE c.id=item AND c.state='received';
  IF stopped AND resume IS NULL THEN PERFORM admin.refuse(400,'a decision is needed'); END IF;
  UPDATE public.complaints c SET answer=words,answered_at=clock_timestamp(),answered_by=who.id,state='resolved' WHERE c.id=item AND c.state='received' RETURNING c.answered_at INTO done;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM public.reply_feedback f WHERE f.id=item AND f.appeal FOR UPDATE) THEN PERFORM admin.refuse(410,'withdrawn'); END IF;
  UPDATE public.reply_feedback f SET answer=words,answered_at=clock_timestamp(),answered_by=who.id WHERE f.id=item AND f.answered_at IS NULL RETURNING f.answered_at INTO done;
 END IF;
 IF done IS NULL THEN PERFORM admin.refuse(409,'already answered'); END IF;
 -- A file built before this holds the complaint without its answer.
 UPDATE public.exports SET revoked_at=clock_timestamp(),body=null WHERE user_id=account AND revoked_at IS NULL;
 IF stopped AND resume THEN UPDATE public.accounts SET minor_at=null WHERE user_id=account; END IF;
 PERFORM admin.note(who,'complaint_answer',item::text,null,jsonb_build_object('account',account,'source',origin)
  ||CASE WHEN stopped THEN jsonb_build_object('replies',CASE WHEN resume THEN 'resumed' ELSE 'stopped' END) ELSE '{}'::jsonb END);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION admin.about_stop(public.complaints),admin.answer_complaint(text,text,uuid,text,boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION admin.answer_complaint(text,text,uuid,text,boolean) TO momo_console;
