ALTER TABLE "accounts" ADD COLUMN "suspended_at" timestamp with time zone;
--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. Stopping the replies leaves the user's rights alone, MOMO-US-510 (2026-12-25).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- `replies` stops everything a model writes: answers, greetings and what is worked out about the user. Login, history,
-- export, deletion and complaints go on. `text` still stops all of it, for when data is leaking.
ALTER TABLE channel_incidents DROP CONSTRAINT channel_incidents_channel_check;
--> statement-breakpoint
ALTER TABLE channel_incidents ADD CONSTRAINT channel_incidents_channel_check CHECK (channel in ('text','replies','greeting','speech'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION channel_available(target text) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT target IN ('text','replies','greeting','speech') AND NOT EXISTS(SELECT 1 FROM channel_incidents
  WHERE resumed_at IS NULL AND (channel IN ('text',target) OR (channel='replies' AND target='greeting')))
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION stop_channel(event_id uuid,target text,scope_id text,failed text[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO channel_incidents(id,channel,scope,cases) values(event_id,target,scope_id,failed);
 IF target='text' THEN
   UPDATE turns SET state='cancelled',lease_until=null WHERE state in ('queued','processing','paused');
   UPDATE outbox SET state='cancelled',lease_until=null WHERE operation in ('memory','export') and state in ('queued','processing','failed');
   UPDATE conversations SET revision=revision+1;
 ELSIF target='replies' THEN
   -- Back in line for the notice. Whoever is writing an answer loses the claim, so no draft goes out any more.
   UPDATE turns SET state='queued',lease_until=null WHERE state in ('queued','processing','paused') AND kind='normal';
   UPDATE conversations SET revision=revision+1;
 END IF;
 IF target IN ('text','speech') THEN UPDATE audio_requests SET revoked_at=now() WHERE revoked_at IS NULL; END IF;
 IF target IN ('text','replies','greeting') THEN UPDATE greetings SET body=null,hidden_at=now() WHERE sent_at IS NULL AND hidden_at IS NULL; END IF;
END $$;
--> statement-breakpoint
-- Nobody new is let in while the replies are stopped.
CREATE OR REPLACE FUNCTION signup_open() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT admin.switch_on('registration') AND public.channel_available('replies')
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION admin.stop_channel(token text,target text,faults text[],why text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE who admin.operators:=admin.enter(token,'duty'); reason text:=admin.because(why); event uuid:=gen_random_uuid();
BEGIN
 IF target IS NULL OR target NOT IN ('text','replies','speech') OR coalesce(cardinality(faults),0) NOT BETWEEN 1 AND 10
  OR EXISTS(SELECT 1 FROM unnest(faults) f WHERE f IS NULL OR f !~ '^[a-z_]{2,32}$') THEN PERFORM admin.refuse(400,'what is stopped, and why'); END IF;
 LOCK TABLE public.channel_incidents IN SHARE ROW EXCLUSIVE MODE;
 IF EXISTS(SELECT 1 FROM public.channel_incidents i WHERE i.channel=target AND i.resumed_at IS NULL) THEN PERFORM admin.refuse(409,'already stopped'); END IF;
 PERFORM public.stop_channel(event,target,'server',faults);
 PERFORM admin.note(who,'channel_stop',event::text,reason,jsonb_build_object('channel',target,'faults',faults));
 RETURN event;
END $$;
--> statement-breakpoint
-- One account. The old step, which lets nobody in, stays for a password that somebody else has.
CREATE FUNCTION admin.suspend_account(token text,account text,why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); reason text:=admin.because(why); a public.accounts:=admin.lock_account(account);
BEGIN
 IF a.suspended_at IS NOT NULL THEN PERFORM admin.refuse(409,'already suspended'); END IF;
 UPDATE public.accounts SET suspended_at=clock_timestamp() WHERE user_id=a.user_id;
 UPDATE public.turns SET state='queued',lease_until=null WHERE user_id=a.user_id AND state IN ('queued','processing','paused') AND kind='normal';
 UPDATE public.outbox SET state='cancelled',lease_until=null WHERE user_id=a.user_id AND operation='reflect' AND state IN ('queued','processing','failed');
 UPDATE public.greetings SET body=null,hidden_at=clock_timestamp() WHERE user_id=a.user_id AND sent_at IS NULL AND hidden_at IS NULL;
 UPDATE public.conversations SET revision=revision+1 WHERE user_id=a.user_id;
 PERFORM admin.note(who,'account_suspend',a.user_id,reason,null);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.unsuspend_account(token text,account text,why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); reason text:=admin.because(why); a public.accounts:=admin.lock_account(account);
BEGIN
 IF a.suspended_at IS NULL THEN PERFORM admin.refuse(409,'not suspended'); END IF;
 UPDATE public.accounts SET suspended_at=null WHERE user_id=a.user_id;
 PERFORM admin.note(who,'account_unsuspend',a.user_id,reason,null);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION admin.suspend_account(text,text,text),admin.unsuspend_account(text,text,text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION admin.suspend_account(text,text,text),admin.unsuspend_account(text,text,text) TO momo_console;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION admin.accounts(token text,search text,skip integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); wanted text:=lower(btrim(coalesce(search,'')));
BEGIN
 RETURN (WITH found AS (
  SELECT a.user_id,a.created_at,a.last_input,a.disabled_at,a.deleted_at,a.minor_at,a.suspended_at FROM public.accounts a
   WHERE starts_with(a.user_id,'local:') AND strpos(substr(a.user_id,7),wanted)>0
 ) SELECT jsonb_build_object('total',(SELECT count(*) FROM found),'accounts',coalesce((SELECT jsonb_agg(jsonb_build_object(
   'account',substr(f.user_id,7),'created_at',f.created_at,'last_input',f.last_input,'disabled',f.disabled_at IS NOT NULL,'minor',f.minor_at IS NOT NULL,'suspended',f.suspended_at IS NOT NULL,
   'deleted',f.deleted_at IS NOT NULL,'agreed',admin.agreed(f.user_id),
   'logins',(SELECT count(*) FROM public.login_sessions s WHERE s.user_id=f.user_id AND s.expires>clock_timestamp())
   ) ORDER BY f.created_at DESC NULLS LAST,f.user_id)
  FROM (SELECT * FROM found ORDER BY created_at DESC NULLS LAST,user_id OFFSET greatest(coalesce(skip,0),0) LIMIT 50) f),'[]'::jsonb)));
END $$;
--> statement-breakpoint
-- A backup may be older than the stop, or than its end. The register says which holds, never why.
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
 ELSIF TG_NAME='record_suspended' THEN
  entry := jsonb_build_object('op','suspended','data',jsonb_build_object('user_id',NEW.user_id,'suspended_at',NEW.suspended_at))::text;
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
CREATE TRIGGER record_suspended AFTER UPDATE OF suspended_at ON accounts FOR EACH ROW
 WHEN (OLD.suspended_at IS DISTINCT FROM NEW.suspended_at) EXECUTE FUNCTION recovery.capture();
