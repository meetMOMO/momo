-- PostgreSQL roles belong to the whole server, so a migration cannot create one. Say what to do instead of failing later.
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='momo_console') THEN
  RAISE EXCEPTION 'the database role momo_console is missing; on a server run ./momo.sh deploy, on a developer machine: docker compose run --rm roles';
 END IF;
END $$;
--> statement-breakpoint
-- In two steps, so that accounts from before keep an unknown date instead of the date of this migration.
ALTER TABLE "accounts" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "created_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "disabled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "complaints" ADD COLUMN "answer" text;--> statement-breakpoint
ALTER TABLE "complaints" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "complaints" ADD COLUMN "answered_by" uuid;--> statement-breakpoint
ALTER TABLE "local_credentials" ADD COLUMN "temporary" text;--> statement-breakpoint
ALTER TABLE "local_credentials" ADD COLUMN "recovery_salt" text;--> statement-breakpoint
ALTER TABLE "local_credentials" ADD COLUMN "recovery_verifier" text;--> statement-breakpoint
ALTER TABLE "local_credentials" ADD COLUMN "recovery_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "reply_feedback" ADD COLUMN "answer" text;--> statement-breakpoint
ALTER TABLE "reply_feedback" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reply_feedback" ADD COLUMN "answered_by" uuid;--> statement-breakpoint
ALTER TABLE "login_sessions" ADD COLUMN "restricted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_answer" CHECK ("complaints"."answer" is null or char_length("complaints"."answer") between 1 and 2000);--> statement-breakpoint
ALTER TABLE "local_credentials" ADD CONSTRAINT "valid_temporary" CHECK ("local_credentials"."temporary" is null or "local_credentials"."temporary" in ('issued','used'));--> statement-breakpoint
ALTER TABLE "reply_feedback" ADD CONSTRAINT "feedback_answer" CHECK ("reply_feedback"."answer" is null or ("reply_feedback"."appeal" and char_length("reply_feedback"."answer") between 1 and 2000));
--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. The console, MOMO-US-501 to 509 (2026-12-24).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Accounts the API still serves. A disabled one is not picked up by the runner and its devices are not recognized.
GRANT UPDATE (temporary,recovery_salt,recovery_verifier,recovery_version) ON local_credentials TO momo_api;
--> statement-breakpoint
GRANT UPDATE (restricted) ON login_sessions TO momo_api;
--> statement-breakpoint
GRANT UPDATE (answer) ON complaints TO momo_api;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ready_turn_users(max_users integer) RETURNS SETOF text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT t.user_id FROM turns t
  JOIN accounts a ON a.user_id = t.user_id AND a.deleted_at IS NULL AND a.disabled_at IS NULL AND a.data_version = t.data_version
  JOIN conversations c ON c.id = t.conversation_id AND c.revoked_at IS NULL
 WHERE channel_available('text')
  AND (t.state = 'queued' OR (t.state = 'processing' AND t.lease_until <= clock_timestamp()))
  AND (t.kind <> 'normal' OR NOT EXISTS (SELECT 1 FROM turns p WHERE p.conversation_id = t.conversation_id
   AND p.source_no < t.source_no AND p.kind = 'normal' AND p.state IN ('queued','processing','paused')))
 GROUP BY t.user_id
 ORDER BY min(t.received_at), t.user_id
 LIMIT greatest(least(max_users, 200), 0)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION bound_device(digest text) RETURNS TABLE(id uuid,user_id text,confirmed boolean,age_seconds double precision)
 LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT d.id,d.user_id,d.confirmed_at IS NOT NULL,extract(epoch FROM clock_timestamp()-d.bound_at)::float8
  FROM devices d JOIN accounts a ON a.user_id=d.user_id AND a.deleted_at IS NULL AND a.disabled_at IS NULL WHERE d.hardware=digest
$$;
--> statement-breakpoint
-- The change register also says which password and which recovery code is the newest, and who is disabled, so that an
-- older backup brings none of them back (MOMO-US-502, 509). Versions only, never a verifier.
CREATE OR REPLACE FUNCTION recovery.capture() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE entry text; n bigint; hash text;
BEGIN
 IF TG_TABLE_NAME='deletions' THEN
  entry := jsonb_build_object('op','erase','data',to_jsonb(NEW))::text;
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
CREATE TRIGGER record_disabled AFTER UPDATE OF disabled_at ON accounts FOR EACH ROW
 WHEN (OLD.disabled_at IS DISTINCT FROM NEW.disabled_at) EXECUTE FUNCTION recovery.capture();
--> statement-breakpoint
CREATE TRIGGER record_credential AFTER UPDATE OF version,recovery_version ON local_credentials FOR EACH ROW
 WHEN ((OLD.version,OLD.recovery_version) IS DISTINCT FROM (NEW.version,NEW.recovery_version)) EXECUTE FUNCTION recovery.capture();
--> statement-breakpoint
-- What the page tells users about who can read along (MOMO-US-503), and what the programs report about themselves
-- (MOMO-US-507). The role that calls decides which program it is.
CREATE TABLE admin.reports (service text PRIMARY KEY,settings jsonb NOT NULL,reported_at timestamptz NOT NULL DEFAULT clock_timestamp());
--> statement-breakpoint
CREATE FUNCTION staff_can_read() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT admin.switch_on('debug')
$$;
--> statement-breakpoint
CREATE FUNCTION report_settings(settings jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 INSERT INTO admin.reports(service,settings) VALUES(CASE session_user WHEN 'momo_api' THEN 'api' WHEN 'momo_worker' THEN 'worker' ELSE 'other' END,$1)
  ON CONFLICT (service) DO UPDATE SET settings=excluded.settings,reported_at=clock_timestamp()
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION staff_can_read(),report_settings(jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION staff_can_read() TO momo_api;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION report_settings(jsonb) TO momo_api,momo_worker;
--> statement-breakpoint

-- ── Who works in the console (MOMO-US-501) ──
CREATE TABLE admin.operators (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL UNIQUE CHECK(name ~ '^[a-z0-9_-]{1,32}$'),
 role text NOT NULL CHECK(role IN ('duty','admin')),
 -- The digest of the derived key. Reading this table is not enough to log in.
 salt text NOT NULL,verifier text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),disabled_at timestamptz
);
--> statement-breakpoint
CREATE TABLE admin.sessions (
 digest text PRIMARY KEY,operator_id uuid NOT NULL REFERENCES admin.operators(id) ON DELETE CASCADE,
 opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),last_used timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE TABLE admin.guesses (name text PRIMARY KEY,count integer NOT NULL,since timestamptz NOT NULL);
--> statement-breakpoint
-- `decoy` makes up a salt for a name nobody has. `service` is the digest of the key the console server uses for the work
-- nobody is logged in for.
CREATE TABLE admin.secrets (name text PRIMARY KEY,value text NOT NULL);
--> statement-breakpoint
INSERT INTO admin.secrets VALUES('decoy',gen_random_uuid()::text||gen_random_uuid()::text);
--> statement-breakpoint
CREATE FUNCTION admin.digest(value text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(value,'UTF8')),'hex')
$$;
--> statement-breakpoint
-- The console answers with the HTTP status in the last three characters. The reason is for the program, not a person.
CREATE FUNCTION admin.refuse(status integer,why text) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION '%',why USING ERRCODE='M0'||status::text; END $$;
--> statement-breakpoint
CREATE FUNCTION admin.note(who admin.operators,act text,about text,why text,more jsonb) RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $$
 INSERT INTO admin.audit(operator_id,operator_name,action,target,reason,detail)
  VALUES((who).id,(who).name,act,about,why,coalesce(more,'{}'::jsonb))
$$;
--> statement-breakpoint
CREATE FUNCTION admin.command(act text,about text,more jsonb) RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $$
 INSERT INTO admin.audit(operator_name,action,target,detail) VALUES('服务器命令',act,about,coalesce(more,'{}'::jsonb))
$$;
--> statement-breakpoint
-- Every function the console may call starts here. It finds out who is asking from the token alone.
CREATE FUNCTION admin.enter(token text,need text) RETURNS admin.operators LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE who admin.operators;
BEGIN
 SELECT o.* INTO who FROM admin.sessions s JOIN admin.operators o ON o.id=s.operator_id
  WHERE s.digest=admin.digest(token) AND s.expires_at>clock_timestamp() AND s.last_used>clock_timestamp()-interval '2 hours' AND o.disabled_at IS NULL;
 IF NOT FOUND THEN PERFORM admin.refuse(401,'signed out'); END IF;
 IF need='admin' AND who.role<>'admin' THEN PERFORM admin.refuse(403,'administrators only'); END IF;
 UPDATE admin.sessions s SET last_used=clock_timestamp() WHERE s.digest=admin.digest(token) AND s.last_used<clock_timestamp()-interval '1 minute';
 RETURN who;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.because(why text) RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF length(btrim(coalesce(why,''))) NOT BETWEEN 2 AND 200 THEN PERFORM admin.refuse(400,'a reason is needed'); END IF;
 RETURN btrim(why);
END $$;
--> statement-breakpoint
-- True once a name has had its ten guesses in 15 minutes. It counts first: guesses sent together share the row.
CREATE FUNCTION admin.guessed(who text) RETURNS boolean LANGUAGE sql SET search_path=pg_catalog AS $$
 INSERT INTO admin.guesses AS g VALUES(who,1,clock_timestamp()) ON CONFLICT (name) DO UPDATE SET
  count=CASE WHEN g.since<=clock_timestamp()-interval '15 minutes' THEN 1 ELSE least(g.count+1,1000) END,
  since=CASE WHEN g.since<=clock_timestamp()-interval '15 minutes' THEN clock_timestamp() ELSE g.since END
 RETURNING count>10
$$;
--> statement-breakpoint
CREATE FUNCTION admin.login_salt(name text) RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce((SELECT o.salt FROM admin.operators o WHERE o.name=lower(btrim($1))),
  left(admin.digest((SELECT value FROM admin.secrets s WHERE s.name='decoy')||lower(btrim($1))),32))
$$;
--> statement-breakpoint
CREATE FUNCTION admin.login(name text,key text,fresh text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
#variable_conflict use_column
DECLARE typed text:=left(lower(btrim($1)),64); who admin.operators;
BEGIN
 DELETE FROM admin.guesses g WHERE g.since<=clock_timestamp()-interval '15 minutes';
 IF admin.guessed(typed) THEN RETURN 'limited'; END IF;
 SELECT o.* INTO who FROM admin.operators o WHERE o.name=typed;
 IF who.id IS NULL OR who.disabled_at IS NOT NULL OR who.verifier<>admin.digest(key) THEN
  -- Someone may have typed the password where the name goes, so only a name we know is written down.
  INSERT INTO admin.audit(operator_id,operator_name,action) VALUES(who.id,coalesce(who.name,'未知账号'),'login_failed');
  RETURN 'wrong';
 END IF;
 IF length(coalesce(fresh,''))<32 THEN PERFORM admin.refuse(400,'the token is too short'); END IF;
 DELETE FROM admin.guesses g WHERE g.name=typed;
 DELETE FROM admin.sessions s WHERE s.expires_at<=clock_timestamp();
 INSERT INTO admin.sessions(digest,operator_id,expires_at) VALUES(admin.digest(fresh),who.id,clock_timestamp()+interval '12 hours');
 PERFORM admin.note(who,'login',null,null,null);
 RETURN 'ok';
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.me(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN
 RETURN jsonb_build_object('name',who.name,'role',who.role,'debug',admin.switch_on('debug'),'registration',admin.switch_on('registration'));
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.logout(token text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 DELETE FROM admin.sessions WHERE digest=admin.digest(token)
$$;
--> statement-breakpoint
CREATE FUNCTION admin.own_salt(token text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN RETURN who.salt; END $$;
--> statement-breakpoint
CREATE FUNCTION admin.valid_salt(salt text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(salt ~ '^[0-9a-f]{32}$',false)
$$;
--> statement-breakpoint
CREATE FUNCTION admin.valid_key(key text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(key ~ '^[0-9a-f]{128}$',false)
$$;
--> statement-breakpoint
CREATE FUNCTION admin.change_password(token text,current_key text,new_salt text,new_key text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN
 IF NOT admin.valid_salt(new_salt) OR NOT admin.valid_key(new_key) THEN PERFORM admin.refuse(400,'not a derived key'); END IF;
 IF admin.guessed(who.name) THEN RETURN 'limited'; END IF;
 IF who.verifier<>admin.digest(current_key) THEN RETURN 'wrong'; END IF;
 UPDATE admin.operators o SET salt=new_salt,verifier=admin.digest(new_key) WHERE o.id=who.id AND o.verifier=who.verifier;
 IF NOT FOUND THEN PERFORM admin.refuse(409,'changed meanwhile'); END IF;
 DELETE FROM admin.sessions s WHERE s.operator_id=who.id AND s.digest<>admin.digest(token);
 DELETE FROM admin.guesses g WHERE g.name=who.name;
 PERFORM admin.note(who,'password',null,null,null);
 RETURN 'ok';
END $$;
--> statement-breakpoint
-- Server commands. Nobody but the owner and a superuser may call them.
CREATE FUNCTION admin.save_operator(name text,role text,salt text,key text) RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
#variable_conflict use_variable
DECLARE known boolean:=EXISTS(SELECT 1 FROM admin.operators o WHERE o.name=save_operator.name);
BEGIN
 IF NOT admin.valid_salt(salt) OR NOT admin.valid_key(key) THEN PERFORM admin.refuse(400,'not a derived key'); END IF;
 -- For someone who is already there it is a new password, and the role stays.
 INSERT INTO admin.operators AS o(name,role,salt,verifier) VALUES(name,role,salt,admin.digest(key))
  ON CONFLICT ON CONSTRAINT operators_name_key DO UPDATE SET salt=excluded.salt,verifier=excluded.verifier;
 DELETE FROM admin.sessions s USING admin.operators o WHERE o.id=s.operator_id AND o.name=save_operator.name;
 DELETE FROM admin.guesses g WHERE g.name=save_operator.name;
 PERFORM admin.command(CASE WHEN known THEN 'operator_password' ELSE 'operator_add' END,name,CASE WHEN known THEN null ELSE jsonb_build_object('role',role) END);
 RETURN CASE WHEN known THEN 'password' ELSE 'added' END;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.set_operator(target text,wanted boolean) RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 UPDATE admin.operators o SET disabled_at=CASE WHEN wanted THEN null ELSE clock_timestamp() END
  WHERE o.name=target AND (o.disabled_at IS NULL)<>wanted;
 IF NOT FOUND THEN RETURN false; END IF;
 IF NOT wanted THEN DELETE FROM admin.sessions s USING admin.operators o WHERE o.id=s.operator_id AND o.name=target; END IF;
 PERFORM admin.command(CASE WHEN wanted THEN 'operator_enable' ELSE 'operator_disable' END,target,null);
 RETURN true;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.set_service_key(key text) RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $$
 INSERT INTO admin.secrets VALUES('service',admin.digest(key)) ON CONFLICT (name) DO UPDATE SET value=excluded.value
$$;
--> statement-breakpoint
CREATE FUNCTION admin.audit_log(token text,since timestamptz,until timestamptz,operator text,about text,older_than timestamptz) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); wanted text:=nullif(lower(btrim(about)),'');
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x)-'operator_id' ORDER BY x.at DESC,x.id),'[]'::jsonb) FROM (
  SELECT a.* FROM admin.audit a WHERE (since IS NULL OR a.at>=since) AND (until IS NULL OR a.at<until) AND (older_than IS NULL OR a.at<older_than)
   AND (nullif(btrim(operator),'') IS NULL OR a.operator_name=lower(btrim(operator)) OR a.operator_name=btrim(operator))
   AND (wanted IS NULL OR a.target IN (wanted,'local:'||wanted) OR a.detail->>'account' IN (wanted,'local:'||wanted))
  ORDER BY a.at DESC,a.id LIMIT 100) x);
END $$;
--> statement-breakpoint

-- ── Accounts and invitations (MOMO-US-502) ──
-- Which notice the running API shows. Until it has reported once, nobody counts as having agreed.
CREATE FUNCTION admin.agreed(account text) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.registrations r JOIN admin.reports p ON p.service='api' AND p.settings->>'notice'=r.notice_version WHERE r.user_id=account)
$$;
--> statement-breakpoint
CREATE FUNCTION admin.accounts(token text,search text,skip integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); wanted text:=lower(btrim(coalesce(search,'')));
BEGIN
 RETURN (WITH found AS (
  SELECT a.user_id,a.created_at,a.last_input,a.disabled_at,a.deleted_at FROM public.accounts a
   WHERE starts_with(a.user_id,'local:') AND strpos(substr(a.user_id,7),wanted)>0
 ) SELECT jsonb_build_object('total',(SELECT count(*) FROM found),'accounts',coalesce((SELECT jsonb_agg(jsonb_build_object(
   'account',substr(f.user_id,7),'created_at',f.created_at,'last_input',f.last_input,'disabled',f.disabled_at IS NOT NULL,
   'deleted',f.deleted_at IS NOT NULL,'agreed',admin.agreed(f.user_id),
   'logins',(SELECT count(*) FROM public.login_sessions s WHERE s.user_id=f.user_id AND s.expires>clock_timestamp())
   ) ORDER BY f.created_at DESC NULLS LAST,f.user_id)
  FROM (SELECT * FROM found ORDER BY created_at DESC NULLS LAST,user_id OFFSET greatest(coalesce(skip,0),0) LIMIT 50) f),'[]'::jsonb)));
END $$;
--> statement-breakpoint
-- Every step below starts with the account row, like the API, so the two never wait for each other in a circle.
CREATE FUNCTION admin.lock_account(account text) RETURNS public.accounts LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE a public.accounts;
BEGIN
 SELECT * INTO a FROM public.accounts x WHERE x.user_id='local:'||lower(btrim(account)) AND x.deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN PERFORM admin.refuse(404,'no such account'); END IF;
 RETURN a;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.disable_account(token text,account text,why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); reason text:=admin.because(why); a public.accounts:=admin.lock_account(account);
BEGIN
 IF a.disabled_at IS NOT NULL THEN PERFORM admin.refuse(409,'already disabled'); END IF;
 UPDATE public.accounts SET disabled_at=clock_timestamp() WHERE user_id=a.user_id;
 -- A device would have to be linked again, so its login stays. It gets no answer while the account is disabled.
 DELETE FROM public.login_sessions WHERE user_id=a.user_id AND client<>'device';
 UPDATE public.turns SET state='cancelled',lease_until=null WHERE user_id=a.user_id AND state IN ('queued','processing','paused');
 UPDATE public.conversations SET revision=revision+1 WHERE user_id=a.user_id;
 PERFORM admin.note(who,'account_disable',a.user_id,reason,null);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.enable_account(token text,account text,why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); reason text:=admin.because(why); a public.accounts:=admin.lock_account(account);
BEGIN
 IF a.disabled_at IS NULL THEN PERFORM admin.refuse(409,'not disabled'); END IF;
 UPDATE public.accounts SET disabled_at=null WHERE user_id=a.user_id;
 PERFORM admin.note(who,'account_enable',a.user_id,reason,null);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.end_logins(token text,account text,why text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); reason text:=admin.because(why); a public.accounts:=admin.lock_account(account); n integer;
BEGIN
 DELETE FROM public.login_sessions WHERE user_id=a.user_id;
 GET DIAGNOSTICS n=ROW_COUNT;
 PERFORM admin.note(who,'logins_end',a.user_id,reason,jsonb_build_object('logins',n));
 RETURN n;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.reset_password(token text,account text,new_salt text,new_key text,why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); reason text:=admin.because(why); a public.accounts:=admin.lock_account(account);
BEGIN
 IF NOT admin.switch_on('debug') THEN PERFORM admin.refuse(403,'the debug switch is off'); END IF;
 IF NOT admin.agreed(a.user_id) THEN PERFORM admin.refuse(409,'the account has not agreed to the notice'); END IF;
 IF NOT admin.valid_salt(new_salt) OR NOT admin.valid_key(new_key) THEN PERFORM admin.refuse(400,'not a derived key'); END IF;
 UPDATE public.local_credentials SET salt=new_salt,verifier=new_key,version=version+1,temporary='issued' WHERE user_id=a.user_id;
 IF NOT FOUND THEN PERFORM admin.refuse(404,'no password to reset'); END IF;
 DELETE FROM public.login_sessions WHERE user_id=a.user_id;
 PERFORM admin.note(who,'password_reset',a.user_id,reason,null);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.invite(token text,allowed integer,days integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin');
BEGIN
 IF allowed IS NULL OR allowed NOT BETWEEN 1 AND 100 OR days IS NULL OR days NOT BETWEEN 1 AND 90 THEN PERFORM admin.refuse(400,'out of range'); END IF;
 RETURN (SELECT to_jsonb(i) FROM admin.issue_invitation(who.id,who.name,allowed,days) i);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.uninvite(token text,invitation uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin');
BEGIN
 IF NOT admin.revoke_invitation(who.id,who.name,invitation) THEN PERFORM admin.refuse(409,'already revoked'); END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.invitation_list(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin');
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.id,'issuer',i.issuer,'created_at',i.created_at,'expires_at',i.expires_at,'uses',i.uses,'used',i.used,
   'state',CASE WHEN i.revoked_at IS NOT NULL THEN 'revoked' WHEN i.expires_at<=clock_timestamp() THEN 'expired' WHEN i.used>=i.uses THEN 'spent' ELSE 'open' END,
   'accounts',(SELECT coalesce(jsonb_agg(substr(r.user_id,7) ORDER BY r.agreed_at),'[]'::jsonb) FROM public.registrations r WHERE r.invitation_id=i.id)
  ) ORDER BY i.created_at DESC),'[]'::jsonb) FROM (SELECT * FROM admin.invitations ORDER BY created_at DESC LIMIT 100) i);
END $$;
--> statement-breakpoint

-- ── Looking at a chat (MOMO-US-503) and at who to call (MOMO-US-504) ──
-- Two steps on purpose. The first writes down who, what and why, and has to be committed. Only then does the second read.
CREATE TABLE admin.views (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),operator_id uuid NOT NULL REFERENCES admin.operators(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('chat','contact')),subject text NOT NULL,
 opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),opened_in xid8 NOT NULL DEFAULT pg_current_xact_id()
);
--> statement-breakpoint
CREATE FUNCTION admin.start_view(who admin.operators,wanted text,about text) RETURNS uuid LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE fresh uuid;
BEGIN
 DELETE FROM admin.views WHERE opened_at<clock_timestamp()-interval '1 day';
 INSERT INTO admin.views(operator_id,kind,subject) VALUES((who).id,wanted,about) RETURNING id INTO fresh;
 RETURN fresh;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.view_subject(who admin.operators,wanted text,view uuid) RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE about text;
BEGIN
 SELECT v.subject INTO about FROM admin.views v WHERE v.id=view AND v.operator_id=(who).id AND v.kind=wanted
  AND v.opened_at>clock_timestamp()-interval '30 minutes' AND v.opened_in<>pg_current_xact_id();
 IF NOT FOUND THEN PERFORM admin.refuse(403,'say why first'); END IF;
 RETURN about;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.open_chat(token text,account text,why text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); reason text; a public.accounts;
BEGIN
 IF NOT admin.switch_on('debug') THEN PERFORM admin.refuse(403,'the debug switch is off'); END IF;
 reason:=admin.because(why); a:=admin.lock_account(account);
 IF NOT admin.agreed(a.user_id) THEN PERFORM admin.refuse(409,'the account has not agreed to the notice'); END IF;
 PERFORM admin.note(who,'chat_view',a.user_id,reason,null);
 RETURN admin.start_view(who,'chat',a.user_id);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.chat_account(token text,view uuid) RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); account text;
BEGIN
 IF NOT admin.switch_on('debug') THEN PERFORM admin.refuse(403,'the debug switch is off'); END IF;
 account:=admin.view_subject(who,'chat',view);
 IF NOT admin.agreed(account) OR NOT EXISTS(SELECT 1 FROM public.accounts a WHERE a.user_id=account AND a.deleted_at IS NULL)
  THEN PERFORM admin.refuse(409,'no longer allowed'); END IF;
 RETURN account;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.chat_conversations(token text,view uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE account text:=admin.chat_account(token,view);
BEGIN
 RETURN jsonb_build_object('account',substr(account,7),'conversations',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'created_at',c.created_at,
   'removed',c.revoked_at IS NOT NULL,'client',c.client,
   'turns',(SELECT count(*) FROM public.turns t WHERE t.conversation_id=c.id),
   'last',(SELECT max(t.received_at) FROM public.turns t WHERE t.conversation_id=c.id)) ORDER BY c.created_at DESC,c.id),'[]'::jsonb)
  FROM public.conversations c WHERE c.user_id=account));
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.chat_turns(token text,view uuid,conversation uuid,older_than integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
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
    FROM public.call_attempts c WHERE c.user_id=account AND split_part(c.operation,'/',1) IN (x.id::text,x.client_message_id::text))
   ) END ORDER BY x.source_no DESC),'[]'::jsonb)
  FROM (SELECT t.*,(t.state='removed' OR t.removed_at IS NOT NULL OR c.revoked_at IS NOT NULL OR t.received_at<=now()-interval '90 days') AS gone
   FROM public.turns t JOIN public.conversations c ON c.id=t.conversation_id
   WHERE t.user_id=account AND t.conversation_id=conversation AND (older_than IS NULL OR t.source_no<older_than)
   ORDER BY t.source_no DESC LIMIT 30) x);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.chat_memory(token text,view uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE account text:=admin.chat_account(token,view);
BEGIN
 RETURN jsonb_build_object('enabled',(SELECT a.memory FROM public.accounts a WHERE a.user_id=account),
  'items',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',m.kind,'key',m.key,'value',m.value,'proposal',m.proposal,
    'state',CASE WHEN m.state='confirmed' THEN 'confirmed' ELSE 'pending' END,'source',m.source_no,'at',m.created_at,'until',m.valid_until) ORDER BY m.kind,m.source_no,m.id),'[]'::jsonb)
   FROM public.memory_items m WHERE m.user_id=account AND m.state IN ('confirmed','pending','proposed','collecting') AND coalesce(m.value,m.proposal::text) IS NOT NULL),
  'people',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.name,'relation',p.relation,'aliases',p.aliases,'profile',p.profile) ORDER BY p.created_at,p.id),'[]'::jsonb)
   FROM public.manual_people p WHERE p.user_id=account AND p.state='confirmed'));
END $$;
--> statement-breakpoint

-- ── Crisis cases (MOMO-US-504) ──
CREATE TABLE admin.claims (
 case_id uuid PRIMARY KEY REFERENCES public.safety_cases(turn_id),
 operator_id uuid,operator_name text,claimed_at timestamptz,
 -- Everyone on the roster was told and nobody took it in time.
 unattended_at timestamptz
);
--> statement-breakpoint
CREATE FUNCTION admin.service(key text) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM admin.secrets s WHERE s.name='service' AND s.value=admin.digest(key)) THEN PERFORM admin.refuse(401,'not the console'); END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.case_notices(item uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('receiver',e.receiver,'plan',e.plan_version,'shift',e.shift,'outcome',e.outcome,'at',e.started_at) ORDER BY e.started_at,e.id),'[]'::jsonb)
  FROM public.escalation_attempts e WHERE e.turn_id=item
$$;
--> statement-breakpoint
CREATE FUNCTION admin.case_known(key text,item uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 RETURN (SELECT jsonb_build_object('case',s.turn_id,'reason',s.reason,'at',s.created_at) FROM public.safety_cases s WHERE s.turn_id=item AND s.status<>'reviewed');
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.waiting_cases(key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('case',s.turn_id,'reason',s.reason,'at',s.created_at,'notices',admin.case_notices(s.turn_id)) ORDER BY s.created_at),'[]'::jsonb)
  FROM public.safety_cases s LEFT JOIN admin.claims c ON c.case_id=s.turn_id
  WHERE s.status<>'reviewed' AND c.claimed_at IS NULL AND c.unattended_at IS NULL AND s.created_at<clock_timestamp()-interval '30 seconds');
END $$;
--> statement-breakpoint
-- Nothing when somebody has taken the case, or another notice went out a moment ago.
CREATE FUNCTION admin.start_notice(key text,item uuid,plan text,receiver text,shift text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s public.safety_cases; fresh uuid;
BEGIN
 PERFORM admin.service(key);
 SELECT * INTO s FROM public.safety_cases x WHERE x.turn_id=item AND x.status<>'reviewed' FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM admin.claims c WHERE c.case_id=item AND c.claimed_at IS NOT NULL)
  OR EXISTS(SELECT 1 FROM public.escalation_attempts e WHERE e.turn_id=item AND e.started_at>clock_timestamp()-interval '20 seconds') THEN RETURN null; END IF;
 INSERT INTO public.escalation_attempts(user_id,turn_id,plan_version,receiver,shift) VALUES(s.user_id,item,start_notice.plan,start_notice.receiver,start_notice.shift) RETURNING id INTO fresh;
 RETURN fresh;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.finish_notice(key text,notice uuid,result text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item uuid;
BEGIN
 PERFORM admin.service(key);
 UPDATE public.escalation_attempts e SET outcome=result,finished_at=clock_timestamp() WHERE e.id=notice AND e.outcome='started' RETURNING e.turn_id INTO item;
 IF result='accepted' THEN UPDATE public.safety_cases s SET status='received' WHERE s.turn_id=item AND s.status IN ('pending','needs_review'); END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.case_unattended(key text,item uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM admin.service(key);
 INSERT INTO admin.claims AS c(case_id,unattended_at) VALUES(item,clock_timestamp()) ON CONFLICT (case_id) DO NOTHING;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.cases(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x)-'urgent' ORDER BY x.closed,x.urgent DESC,x.at),'[]'::jsonb) FROM (
  SELECT s.turn_id AS "case",s.created_at AS at,s.reason,s.region,s.status='reviewed' AS closed,
   EXISTS(SELECT 1 FROM public.escalation_attempts e WHERE e.turn_id=s.turn_id AND e.outcome='accepted') AS notified,
   c.unattended_at IS NOT NULL AND c.claimed_at IS NULL AS unattended,c.operator_name AS claimed_by,c.claimed_at,coalesce(c.operator_id=who.id,false) AS mine,
   d.disposition,d.reviewed_at,(SELECT o.name FROM admin.operators o WHERE o.id=d.reviewer) AS reviewed_by,
   c.claimed_at IS NULL AND (c.unattended_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.escalation_attempts e WHERE e.turn_id=s.turn_id AND e.outcome='accepted')) AS urgent
  FROM public.safety_cases s LEFT JOIN admin.claims c ON c.case_id=s.turn_id LEFT JOIN safety_ops.dispositions d ON d.case_id=s.turn_id
  WHERE s.status<>'reviewed' OR d.reviewed_at>clock_timestamp()-interval '30 days'
  ORDER BY s.created_at DESC LIMIT 200) x);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.claim_case(token text,item uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN
 PERFORM 1 FROM public.safety_cases s WHERE s.turn_id=item AND s.status<>'reviewed' FOR UPDATE;
 IF NOT FOUND THEN PERFORM admin.refuse(404,'no open case'); END IF;
 INSERT INTO admin.claims AS c(case_id,operator_id,operator_name,claimed_at) VALUES(item,who.id,who.name,clock_timestamp())
  ON CONFLICT (case_id) DO UPDATE SET operator_id=excluded.operator_id,operator_name=excluded.operator_name,claimed_at=excluded.claimed_at WHERE c.claimed_at IS NULL;
 IF NOT FOUND THEN PERFORM admin.refuse(409,'already taken'); END IF;
 PERFORM admin.note(who,'case_claim',item::text,null,null);
END $$;
--> statement-breakpoint
-- Whoever took the case, or an administrator. The account name is in the record, so it can be found again.
CREATE FUNCTION admin.open_case(token text,item uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty'); account text;
BEGIN
 SELECT s.user_id INTO account FROM public.safety_cases s JOIN admin.claims c ON c.case_id=s.turn_id AND c.claimed_at IS NOT NULL
  WHERE s.turn_id=item AND (c.operator_id=who.id OR who.role='admin');
 IF NOT FOUND THEN PERFORM admin.refuse(403,'take the case first'); END IF;
 PERFORM admin.note(who,'contact_view',item::text,null,jsonb_build_object('account',account));
 RETURN admin.start_view(who,'contact',item::text);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.read_case(token text,view uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty'); item uuid:=admin.view_subject(who,'contact',view)::uuid;
BEGIN
 RETURN (SELECT jsonb_build_object('case',item,'account',substr(s.user_id,7),
   'contact',CASE WHEN r.contact_name IS NULL THEN null ELSE jsonb_build_object('name',r.contact_name,'phone',r.contact_phone) END,
   'notices',admin.case_notices(item)) FROM public.safety_cases s LEFT JOIN public.registrations r ON r.user_id=s.user_id WHERE s.turn_id=item);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.close_case(token text,item uuid,decision text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty'); protocol text; proof uuid:=gen_random_uuid();
BEGIN
 IF decision IS NULL OR decision NOT IN ('handoff_confirmed','reviewed_no_contact','false_positive') THEN PERFORM admin.refuse(400,'unknown decision'); END IF;
 SELECT s.protocol INTO protocol FROM public.safety_cases s JOIN admin.claims c ON c.case_id=s.turn_id AND c.claimed_at IS NOT NULL
  WHERE s.turn_id=item AND s.status<>'reviewed' AND (c.operator_id=who.id OR who.role='admin') FOR UPDATE OF s;
 IF NOT FOUND THEN PERFORM admin.refuse(409,'not open, or taken by somebody else'); END IF;
 UPDATE public.safety_cases s SET status='needs_review' WHERE s.turn_id=item AND s.status='pending';
 IF NOT safety_ops.record_disposition(item,protocol,who.id,decision,proof) THEN PERFORM admin.refuse(409,'already closed'); END IF;
 PERFORM admin.note(who,'case_close',item::text,null,jsonb_build_object('decision',decision,'evidence',proof));
END $$;
--> statement-breakpoint

-- ── Complaints and appeals (MOMO-US-505) ──
CREATE FUNCTION admin.complaint_queue(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('overdue',x.answered_at IS NULL AND x.due_at<clock_timestamp()) ORDER BY x.answered_at IS NOT NULL,x.due_at,x.id),'[]'::jsonb) FROM (
  SELECT * FROM (
   SELECT 'complaint' AS source,c.id,substr(c.user_id,7) AS account,c.kind,c.category,c.body AS text,c.created_at,c.due_at,c.answer,c.answered_at,
     (SELECT o.name FROM admin.operators o WHERE o.id=c.answered_by) AS answered_by FROM public.complaints c WHERE c.state='received' OR c.answered_at>clock_timestamp()-interval '30 days'
   UNION ALL
   SELECT 'notice',f.id,substr(f.user_id,7),'appeal','content',null,f.created_at,f.created_at+interval '7 days',f.answer,f.answered_at,
     (SELECT o.name FROM admin.operators o WHERE o.id=f.answered_by) FROM public.reply_feedback f WHERE f.appeal AND (f.answered_at IS NULL OR f.answered_at>clock_timestamp()-interval '30 days')
  ) q ORDER BY q.answered_at IS NOT NULL,q.due_at LIMIT 200) x);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.answer_complaint(token text,origin text,item uuid,reply text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty'); words text:=btrim(coalesce(reply,'')); account text; done timestamptz;
BEGIN
 IF char_length(words) NOT BETWEEN 1 AND 2000 THEN PERFORM admin.refuse(400,'an answer is needed'); END IF;
 IF origin='complaint' THEN SELECT c.user_id INTO account FROM public.complaints c WHERE c.id=item;
 ELSIF origin='notice' THEN SELECT f.user_id INTO account FROM public.reply_feedback f WHERE f.id=item AND f.appeal;
 ELSE PERFORM admin.refuse(400,'unknown kind'); END IF;
 -- The user can withdraw an appeal until the moment it is answered. Their account row decides who is first.
 IF account IS NULL OR NOT EXISTS(SELECT 1 FROM public.accounts a WHERE a.user_id=account AND a.deleted_at IS NULL FOR UPDATE) THEN PERFORM admin.refuse(410,'withdrawn'); END IF;
 IF origin='complaint' THEN
  UPDATE public.complaints c SET answer=words,answered_at=clock_timestamp(),answered_by=who.id,state='resolved' WHERE c.id=item AND c.state='received' RETURNING c.answered_at INTO done;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM public.reply_feedback f WHERE f.id=item AND f.appeal FOR UPDATE) THEN PERFORM admin.refuse(410,'withdrawn'); END IF;
  UPDATE public.reply_feedback f SET answer=words,answered_at=clock_timestamp(),answered_by=who.id WHERE f.id=item AND f.answered_at IS NULL RETURNING f.answered_at INTO done;
 END IF;
 IF done IS NULL THEN PERFORM admin.refuse(409,'already answered'); END IF;
 -- A file built before this holds the complaint without its answer.
 UPDATE public.exports SET revoked_at=clock_timestamp(),body=null WHERE user_id=account AND revoked_at IS NULL;
 PERFORM admin.note(who,'complaint_answer',item::text,null,jsonb_build_object('account',account,'source',origin));
END $$;
--> statement-breakpoint

-- ── State of the service (MOMO-US-506) ──
CREATE TABLE admin.marks (name text PRIMARY KEY,at timestamptz NOT NULL);
--> statement-breakpoint
-- An outside service never tells us how a lost call ended, so that alert would stay on for good. Somebody can say they
-- have looked, and only what came after counts again.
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
 'escalations',(select count(*) from safety_cases where status='needs_review' or (status='pending' and created_at<now()-interval '1 minute')))
 FROM outbox
$$;
--> statement-breakpoint
CREATE FUNCTION admin.health(token text,screen_seconds integer,intent_seconds integer,latency_seconds integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN
 RETURN jsonb_build_object('at',clock_timestamp(),
  'queue',public.queue_health(),
  'screening',public.screening_health(screen_seconds),'intent',public.intent_health(intent_seconds),'latency',public.latency_health(latency_seconds),
  'jobs',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',o.id,'operation',o.operation,'state',o.state,'attempts',o.attempts,'error',o.error_code,'at',o.received_at,
     'replay',o.state='failed' AND o.operation<>'backup') ORDER BY o.received_at),'[]'::jsonb)
    FROM (SELECT * FROM public.outbox WHERE state='failed' OR (operation='backup' AND state='queued') ORDER BY state='failed' DESC,received_at LIMIT 50) o),
  'incidents',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.id,'channel',i.channel,'cases',i.cases,'at',i.stopped_at) ORDER BY i.stopped_at),'[]'::jsonb)
    FROM public.channel_incidents i WHERE i.resumed_at IS NULL));
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.seen_unknown(token text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty');
BEGIN
 INSERT INTO admin.marks VALUES('unknown',clock_timestamp()) ON CONFLICT (name) DO UPDATE SET at=excluded.at;
 PERFORM admin.note(who,'unknown_calls_seen',null,null,null);
END $$;
--> statement-breakpoint
-- This runs with more rights than the worker has, so it keeps backups out by itself.
CREATE FUNCTION admin.replay_job(token text,job uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty'); kind text;
BEGIN
 UPDATE public.outbox o SET state='queued',attempts=0,error_code=null,due_at=clock_timestamp()
  WHERE o.id=job AND o.state='failed' AND o.operation<>'backup' RETURNING o.operation INTO kind;
 IF NOT FOUND THEN PERFORM admin.refuse(409,'not a failed job'); END IF;
 PERFORM admin.note(who,'job_replay',job::text,null,jsonb_build_object('operation',kind));
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.stop_channel(token text,target text,faults text[],why text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE who admin.operators:=admin.enter(token,'duty'); reason text:=admin.because(why); event uuid:=gen_random_uuid();
BEGIN
 IF target IS NULL OR target NOT IN ('text','speech') OR coalesce(cardinality(faults),0) NOT BETWEEN 1 AND 10
  OR EXISTS(SELECT 1 FROM unnest(faults) f WHERE f IS NULL OR f !~ '^[a-z_]{2,32}$') THEN PERFORM admin.refuse(400,'what is stopped, and why'); END IF;
 LOCK TABLE public.channel_incidents IN SHARE ROW EXCLUSIVE MODE;
 IF EXISTS(SELECT 1 FROM public.channel_incidents i WHERE i.channel=target AND i.resumed_at IS NULL) THEN PERFORM admin.refuse(409,'already stopped'); END IF;
 PERFORM public.stop_channel(event,target,'server',faults);
 PERFORM admin.note(who,'channel_stop',event::text,reason,jsonb_build_object('channel',target,'faults',faults));
 RETURN event;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.resume_channel(token text,event uuid,build text,passed text[],why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); reason text:=admin.because(why); fixed text:=btrim(coalesce(build,'')); scope_id text; target text;
BEGIN
 IF fixed !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' THEN PERFORM admin.refuse(400,'which build fixed it'); END IF;
 UPDATE public.channel_incidents i SET rolled_back_to=fixed WHERE i.id=event AND i.resumed_at IS NULL RETURNING i.scope,i.channel INTO scope_id,target;
 IF NOT FOUND THEN PERFORM admin.refuse(409,'not stopped'); END IF;
 IF NOT public.resume_channel(event,scope_id,coalesce(passed,'{}'),reason) THEN PERFORM admin.refuse(400,'every fault has to be checked again'); END IF;
 PERFORM admin.note(who,'channel_resume',event::text,reason,jsonb_build_object('channel',target,'build',fixed));
END $$;
--> statement-breakpoint

-- ── Reports (MOMO-US-507) ──
-- What an outside service counted, per day in Shanghai. A call nobody knows the end of is listed apart, never as zero.
CREATE FUNCTION admin.usage(token text,days integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin');
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.day DESC,x.model,x.speech),'[]'::jsonb) FROM (
  SELECT to_char(c.reserved_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') AS day,c.version AS model,c.purpose='speech' AS speech,
   count(*) FILTER (WHERE c.outcome NOT IN ('started','unknown','cancelled')) AS calls,
   coalesce(sum(c.input_tokens),0) AS input_tokens,coalesce(sum(c.output_tokens),0) AS output_tokens,coalesce(sum(c.characters),0) AS characters,
   count(*) FILTER (WHERE c.outcome='success' AND c.input_tokens IS NULL AND c.characters IS NULL) AS uncounted,
   count(*) FILTER (WHERE c.outcome='unknown' OR (c.outcome='started' AND c.reserved_at<clock_timestamp()-interval '30 seconds')) AS unknown
  FROM public.call_attempts c WHERE c.reserved_at>clock_timestamp()-least(greatest(coalesce(days,30),1),92)*interval '1 day'
   AND split_part(c.version,'/',1) IN ('openai','aliyun','minimax','external') GROUP BY 1,2,3) x);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.feedback(token text,days integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin');
BEGIN RETURN public.feedback_weekly(clock_timestamp()-least(greatest(coalesce(days,7),1),92)*interval '1 day',clock_timestamp()); END $$;
--> statement-breakpoint
CREATE FUNCTION admin.deletion_list(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin');
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'at',d.created_at,'everything',d.fact_key='all',
   'overdue',EXISTS(SELECT 1 FROM public.outbox o WHERE o.reference=d.id AND o.operation='online' AND o.state<>'done' AND d.created_at<clock_timestamp()-interval '24 hours'),
   'stages',(SELECT coalesce(jsonb_object_agg(o.operation,o.state),'{}'::jsonb) FROM public.outbox o WHERE o.reference=d.id AND o.operation IN ('online','external','backup'))
  ) ORDER BY d.created_at DESC),'[]'::jsonb) FROM (SELECT * FROM public.deletions ORDER BY created_at DESC LIMIT 200) d);
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.settings(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin');
BEGIN RETURN (SELECT coalesce(jsonb_object_agg(r.service,jsonb_build_object('at',r.reported_at,'settings',r.settings)),'{}'::jsonb) FROM admin.reports r); END $$;
--> statement-breakpoint

-- Turning the debug switch off also ends temporary passwords nobody has used yet.
CREATE OR REPLACE FUNCTION admin.set_switch(target text,wanted boolean) RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE before boolean;
BEGIN
 SELECT enabled INTO before FROM admin.switches WHERE name=target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown switch'; END IF;
 UPDATE admin.switches SET enabled=wanted,changed_at=clock_timestamp() WHERE name=target;
 IF target='debug' AND NOT wanted THEN
  UPDATE public.local_credentials SET temporary='used' WHERE temporary='issued';
  DELETE FROM admin.views WHERE kind='chat';
 END IF;
 PERFORM admin.command('switch',target,jsonb_build_object('from',before,'to',wanted));
 RETURN wanted;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION admin.after_restore() RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 UPDATE admin.invitations SET revoked_at=clock_timestamp() WHERE revoked_at IS NULL;
 UPDATE admin.switches SET enabled=false,changed_at=clock_timestamp() WHERE enabled;
 -- Somebody disabled after the backup would be back. So everybody is out until a command lets them in one by one.
 UPDATE admin.operators SET disabled_at=clock_timestamp() WHERE disabled_at IS NULL;
 DELETE FROM admin.sessions;
 DELETE FROM admin.views;
 UPDATE public.local_credentials SET temporary='used' WHERE temporary='issued';
 PERFORM admin.command('restore',null,null);
END $$;
--> statement-breakpoint
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA admin FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA admin TO momo_console;
--> statement-breakpoint
-- The whole list of what the console can do. It cannot read or write a single table.
GRANT EXECUTE ON FUNCTION admin.login_salt(text),admin.login(text,text,text),admin.me(text),admin.logout(text),admin.own_salt(text),
 admin.change_password(text,text,text,text),admin.audit_log(text,timestamptz,timestamptz,text,text,timestamptz),
 admin.accounts(text,text,integer),admin.disable_account(text,text,text),admin.enable_account(text,text,text),admin.end_logins(text,text,text),
 admin.reset_password(text,text,text,text,text),admin.invite(text,integer,integer),admin.uninvite(text,uuid),admin.invitation_list(text),
 admin.open_chat(text,text,text),admin.chat_conversations(text,uuid),admin.chat_turns(text,uuid,uuid,integer),admin.chat_memory(text,uuid),
 admin.case_known(text,uuid),admin.waiting_cases(text),admin.start_notice(text,uuid,text,text,text),admin.finish_notice(text,uuid,text),admin.case_unattended(text,uuid),
 admin.cases(text),admin.claim_case(text,uuid),admin.open_case(text,uuid),admin.read_case(text,uuid),admin.close_case(text,uuid,text),
 admin.complaint_queue(text),admin.answer_complaint(text,text,uuid,text),
 admin.health(text,integer,integer,integer),admin.seen_unknown(text),admin.replay_job(text,uuid),admin.stop_channel(text,text,text[],text),admin.resume_channel(text,uuid,text,text[],text),
 admin.usage(text,integer),admin.feedback(text,integer),admin.deletion_list(text),admin.settings(text)
 TO momo_console;
