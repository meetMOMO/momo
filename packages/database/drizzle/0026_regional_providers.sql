-- Outside services per region, set up in the console, MOMO-US-414, 511, 512 (2026-12-26). One server, one database, and
-- each account belongs to a region that decides who answers it. Everything here is maintained by hand.

-- ── A role for whoever runs the service ──
-- It sets up regions and services and sees the state and the cost. It sees nobody's chats, contacts or cases.
ALTER TABLE admin.operators DROP CONSTRAINT operators_role_check;
--> statement-breakpoint
ALTER TABLE admin.operators ADD CONSTRAINT operators_role_check CHECK(role IN ('duty','ops','admin'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION admin.enter(token text,need text) RETURNS admin.operators LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE who admin.operators;
BEGIN
 SELECT o.* INTO who FROM admin.sessions s JOIN admin.operators o ON o.id=s.operator_id
  WHERE s.digest=admin.digest(token) AND s.expires_at>clock_timestamp() AND s.last_used>clock_timestamp()-interval '2 hours' AND o.disabled_at IS NULL;
 IF NOT FOUND THEN PERFORM admin.refuse(401,'signed out'); END IF;
 -- `any` is for what belongs to everybody who works here. A need nobody wrote down lets only administrators in.
 IF who.role<>'admin' AND need<>'any' AND who.role<>need THEN PERFORM admin.refuse(403,'not for this role'); END IF;
 UPDATE admin.sessions s SET last_used=clock_timestamp() WHERE s.digest=admin.digest(token) AND s.last_used<clock_timestamp()-interval '1 minute';
 RETURN who;
END $$;
--> statement-breakpoint
-- The bodies stay as they are. Only who may call them changes.
DO $$
DECLARE item record; source text; changed text;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('admin.me(text)','duty','any'),('admin.own_salt(text)','duty','any'),('admin.change_password(text,text,text,text)','duty','any'),
  ('admin.health(text,integer,integer,integer)','duty','any'),('admin.stop_channel(text,text,text[],text)','duty','any'),
  ('admin.usage(text,integer)','admin','ops'),('admin.settings(text)','admin','ops')) AS x(name,before,after)
 LOOP
  source:=pg_get_functiondef(item.name::regprocedure);
  changed:=replace(source,format('admin.enter(token,%L)',item.before),format('admin.enter(token,%L)',item.after));
  IF changed=source THEN RAISE EXCEPTION '% does not ask who is calling the way it used to',item.name; END IF;
  EXECUTE changed;
 END LOOP;
END $$;
--> statement-breakpoint

-- ── What is set up ──
-- `stored_in` and `computed_in`: the countries whose services may keep and work on what people in this region say.
CREATE TABLE admin.regions (
 code text PRIMARY KEY CHECK(code ~ '^[A-Z]{2}$'),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 40),
 stored_in text[] NOT NULL,computed_in text[] NOT NULL,
 phone text,phone_source text,phone_checked date,
 opened boolean NOT NULL DEFAULT false,
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((phone IS NULL)=(phone_source IS NULL) AND (phone IS NULL)=(phone_checked IS NULL))
);
--> statement-breakpoint
-- `live` is what the chat service uses, `draft` what somebody is working on. Every change goes into the draft first and
-- has to be tried out before it goes live. The key in both is locked: only the chat service can open it. `was` is what
-- was live before somebody stopped it, so that another company cannot slip in under the same name.
CREATE TABLE admin.providers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL UNIQUE CHECK(length(btrim(name)) BETWEEN 1 AND 40),
 step text NOT NULL CHECK(step IN ('reply','speech','hearing')),
 adapter text NOT NULL CHECK(adapter IN ('chat','minimax','bailian')),
 draft jsonb,live jsonb,was jsonb,
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(draft IS NOT NULL OR live IS NOT NULL)
);
--> statement-breakpoint
-- Who does a step in a region. Without a row the settings file of the server decides, for the server's own region only.
-- An empty list turns the step off.
CREATE TABLE admin.routes (
 region text NOT NULL REFERENCES admin.regions(code),
 step text NOT NULL CHECK(step IN ('reply','speech','hearing')),
 providers uuid[] NOT NULL,previous uuid[],
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(region,step)
);
--> statement-breakpoint
CREATE TABLE admin.provider_checks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 provider uuid NOT NULL REFERENCES admin.providers(id) ON DELETE CASCADE,
 settings jsonb NOT NULL,
 asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),taken_at timestamptz,finished_at timestamptz,
 result jsonb
);
--> statement-breakpoint
CREATE INDEX provider_checks_latest ON admin.provider_checks(provider,asked_at DESC);
--> statement-breakpoint
-- Goes up with every change, so that the chat service can tell with one number whether it has to read again.
CREATE TABLE admin.provider_revision (single boolean PRIMARY KEY DEFAULT true CHECK(single),n bigint NOT NULL);
--> statement-breakpoint
INSERT INTO admin.provider_revision(n) VALUES(0);
--> statement-breakpoint
ALTER TABLE admin.invitations ADD COLUMN region text;
--> statement-breakpoint

-- ── What the chat service reads and answers ──
CREATE FUNCTION provider_revision() RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT n FROM admin.provider_revision
$$;
--> statement-breakpoint
CREATE FUNCTION provider_config() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('revision',(SELECT n FROM admin.provider_revision),
  'regions',(SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) FROM admin.regions r),
  'providers',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'step',p.step,'adapter',p.adapter,'settings',p.live)),'[]'::jsonb) FROM admin.providers p WHERE p.live IS NOT NULL),
  'routes',(SELECT coalesce(jsonb_agg(jsonb_build_object('region',t.region,'step',t.step,'providers',t.providers)),'[]'::jsonb) FROM admin.routes t))
$$;
--> statement-breakpoint
-- One at a time, and never twice: a check that was taken and never finished stays that way.
CREATE FUNCTION take_provider_check() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE admin.provider_checks c SET taken_at=clock_timestamp() FROM admin.providers p
  WHERE p.id=c.provider AND c.id=(SELECT w.id FROM admin.provider_checks w WHERE w.taken_at IS NULL AND w.asked_at>clock_timestamp()-interval '2 minutes'
   ORDER BY w.asked_at LIMIT 1 FOR UPDATE SKIP LOCKED)
  RETURNING jsonb_build_object('id',c.id,'step',p.step,'adapter',p.adapter,'settings',c.settings)
$$;
--> statement-breakpoint
CREATE FUNCTION finish_provider_check(target uuid,outcome jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE admin.provider_checks SET finished_at=clock_timestamp(),result=outcome WHERE id=target AND taken_at IS NOT NULL AND finished_at IS NULL
$$;
--> statement-breakpoint
CREATE FUNCTION invitation_region(invitation uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT region FROM admin.invitations WHERE id=invitation
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION provider_revision(),provider_config(),take_provider_check(),finish_provider_check(uuid,jsonb),invitation_region(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION provider_revision(),provider_config(),take_provider_check(),finish_provider_check(uuid,jsonb),invitation_region(uuid) TO momo_api;
--> statement-breakpoint

-- ── Rules ── A refusal is one word, which the page turns into a sentence.
CREATE FUNCTION admin.reported() RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce((SELECT settings FROM admin.reports WHERE service='api'),'{}'::jsonb)
$$;
--> statement-breakpoint
CREATE FUNCTION admin.providers_changed() RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $$
 UPDATE admin.provider_revision SET n=n+1
$$;
--> statement-breakpoint
-- Two changes at once would each be right on their own and wrong together.
CREATE FUNCTION admin.lock_providers() RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $$
 SELECT n FROM admin.provider_revision FOR UPDATE
$$;
--> statement-breakpoint
CREATE FUNCTION admin.countries(value text[]) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(cardinality(value),0) BETWEEN 1 AND 30 AND NOT EXISTS(SELECT 1 FROM unnest(value) c WHERE c IS NULL OR c !~ '^[A-Z]{2}$')
$$;
--> statement-breakpoint
CREATE FUNCTION admin.words(value jsonb) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN jsonb_typeof(value)='array' THEN ARRAY(SELECT jsonb_array_elements_text(value)) END
$$;
--> statement-breakpoint
-- Who gets to read what people say, and where. When this changes, people have to be asked again (MOMO-US-020).
CREATE FUNCTION admin.readers(settings jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('company',lower(btrim(settings->>'company')),
  'stored_in',ARRAY(SELECT DISTINCT c FROM unnest(admin.words(settings->'stored_in')) c ORDER BY c),
  'computed_in',ARRAY(SELECT DISTINCT c FROM unnest(admin.words(settings->'computed_in')) c ORDER BY c))
$$;
--> statement-breakpoint
-- What still has to be found out about a service before it may be used.
CREATE FUNCTION admin.unknown_facts(settings jsonb) RETURNS text[] LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT ARRAY(SELECT name FROM (VALUES
  ('company',length(btrim(coalesce(settings->>'company','')))>=2),
  ('stored_in',admin.countries(admin.words(settings->'stored_in'))),('computed_in',admin.countries(admin.words(settings->'computed_in'))),
  ('retention',length(btrim(coalesce(settings->>'retention','')))>=2),('training',length(btrim(coalesce(settings->>'training','')))>=2),
  ('source',coalesce(settings->>'source','') ~ '^https://[^[:space:]]+$'),
  ('checked',coalesce(settings->>'checked','') ~ '^\d{4}-\d{2}-\d{2}$' AND settings->>'checked'<=to_char(clock_timestamp()+interval '14 hours','YYYY-MM-DD')),
  ('key',coalesce(settings->>'sealed','')<>'')) AS f(name,known) WHERE NOT known)
$$;
--> statement-breakpoint
-- Somebody real signed up in this region. An account whose region is not set up here belongs to the server's own.
CREATE FUNCTION admin.real_people(code text) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.registrations r JOIN public.accounts a ON a.user_id=r.user_id
  WHERE r.origin='invited' AND a.deleted_at IS NULL AND (a.region=code
   OR (a.region='unknown' AND code=admin.reported()->>'region')))
$$;
--> statement-breakpoint
CREATE FUNCTION admin.check_place(settings jsonb,code text) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r admin.regions;
BEGIN
 SELECT * INTO STRICT r FROM admin.regions x WHERE x.code=check_place.code;
 IF NOT coalesce(admin.words(settings->'stored_in')<@r.stored_in,false) THEN PERFORM admin.refuse(409,'stored_elsewhere'); END IF;
 IF NOT coalesce(admin.words(settings->'computed_in')<@r.computed_in,false) THEN PERFORM admin.refuse(409,'computed_elsewhere'); END IF;
END $$;
--> statement-breakpoint
-- Before other people than the ones who agreed get to read along, and before a model nobody evaluated writes to them.
CREATE FUNCTION admin.check_reply(settings jsonb,before jsonb,code text) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE report jsonb:=admin.reported();
BEGIN
 IF NOT admin.real_people(code) THEN RETURN; END IF;
 IF NOT coalesce(report->'evaluated'->code ? (settings->>'model'),false) THEN PERFORM admin.refuse(409,'not_evaluated'); END IF;
 IF before IS NULL THEN
  -- So far the settings file decided, which says nothing about the company. The same address is the same company.
  IF code IS DISTINCT FROM report->>'region' OR settings->>'base_url' IS DISTINCT FROM report->'steps'->'reply'->>'address' THEN PERFORM admin.refuse(409,'consent_needed'); END IF;
 ELSIF admin.readers(settings)<>admin.readers(before) THEN PERFORM admin.refuse(409,'consent_needed'); END IF;
END $$;
--> statement-breakpoint

-- ── What the console can do ──
CREATE FUNCTION admin.provider_setup(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'ops'); report jsonb:=admin.reported();
BEGIN
 RETURN jsonb_build_object(
  'server',jsonb_build_object('region',report->>'region','country',report->>'country','lock',report->>'provider_lock','hosts',coalesce(report->'provider_hosts','[]'::jsonb),'steps',coalesce(report->'steps','{}'::jsonb)),
  'regions',(SELECT coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('people',admin.real_people(r.code),'evaluated',coalesce(report->'evaluated'->r.code,'[]'::jsonb),
    'routes',(SELECT coalesce(jsonb_object_agg(t.step,jsonb_build_object('providers',t.providers,'previous',t.previous,'changed_at',t.changed_at)),'{}'::jsonb) FROM admin.routes t WHERE t.region=r.code)) ORDER BY r.code),'[]'::jsonb) FROM admin.regions r),
  'providers',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'step',p.step,'adapter',p.adapter,'changed_at',p.changed_at,
    'draft',p.draft-'sealed','live',p.live-'sealed','missing',admin.unknown_facts(coalesce(p.draft,p.live)),
    'check',(SELECT jsonb_build_object('id',c.id,'asked_at',c.asked_at,'finished_at',c.finished_at,'result',c.result,'current',c.settings=coalesce(p.draft,p.live)) FROM admin.provider_checks c WHERE c.provider=p.id ORDER BY c.asked_at DESC LIMIT 1))
   ORDER BY p.step,p.name),'[]'::jsonb) FROM admin.providers p));
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.save_region(token text,region text,title text,stored text[],computed text[],line text,line_source text,line_checked date,why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'ops'); reason text:=admin.because(why); before admin.regions; used jsonb;
BEGIN
 PERFORM admin.lock_providers();
 IF region IS NULL OR region !~ '^[A-Z]{2}$' OR NOT admin.countries(stored) OR NOT admin.countries(computed) OR length(btrim(coalesce(title,''))) NOT BETWEEN 1 AND 40 THEN PERFORM admin.refuse(400,'incomplete'); END IF;
 IF line IS NOT NULL AND (line !~ '^\+?\d[\d -]{1,22}\d$' OR length(btrim(coalesce(line_source,'')))<2 OR line_checked IS NULL OR line_checked>(clock_timestamp()+interval '14 hours')::date) THEN PERFORM admin.refuse(400,'phone'); END IF;
 SELECT * INTO before FROM admin.regions r WHERE r.code=region;
 INSERT INTO admin.regions AS r(code,name,stored_in,computed_in,phone,phone_source,phone_checked)
  VALUES(region,btrim(title),stored,computed,line,CASE WHEN line IS NOT NULL THEN btrim(line_source) END,CASE WHEN line IS NOT NULL THEN line_checked END)
  ON CONFLICT (code) DO UPDATE SET name=excluded.name,stored_in=excluded.stored_in,computed_in=excluded.computed_in,
   phone=excluded.phone,phone_source=excluded.phone_source,phone_checked=excluded.phone_checked,changed_at=clock_timestamp();
 -- Stricter rules must not leave a service in use that breaks them.
 FOR used IN SELECT p.live FROM admin.routes t JOIN admin.providers p ON p.id=ANY(t.providers) WHERE t.region=save_region.region AND p.live IS NOT NULL LOOP
  PERFORM admin.check_place(used,region);
 END LOOP;
 IF before.opened AND NOT coalesce(admin.reported()->>'country'=ANY(stored),false) THEN PERFORM admin.refuse(409,'server_elsewhere'); END IF;
 PERFORM admin.providers_changed();
 PERFORM admin.note(who,'region_save',region,reason,jsonb_build_object('name',btrim(title),'stored_in',stored,'computed_in',computed,'phone',line,'before',CASE WHEN before.code IS NOT NULL THEN jsonb_build_object('stored_in',before.stored_in,'computed_in',before.computed_in,'phone',before.phone) END));
END $$;
--> statement-breakpoint
-- Lets invitations for the region go out. The server itself keeps every account, so it has to stand where that is allowed.
CREATE FUNCTION admin.open_region(token text,region text,wanted boolean,why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'ops'); reason text:=admin.because(why); r admin.regions; country text:=admin.reported()->>'country';
BEGIN
 PERFORM admin.lock_providers();
 SELECT * INTO r FROM admin.regions x WHERE x.code=region;
 IF NOT FOUND THEN PERFORM admin.refuse(404,'no such region'); END IF;
 IF r.opened=wanted THEN PERFORM admin.refuse(409,'already so'); END IF;
 IF wanted THEN
  IF country IS NULL THEN PERFORM admin.refuse(409,'server_unknown'); END IF;
  IF NOT country=ANY(r.stored_in) THEN PERFORM admin.refuse(409,'server_elsewhere'); END IF;
  IF r.phone IS NULL THEN PERFORM admin.refuse(409,'phone_needed'); END IF;
  IF NOT EXISTS(SELECT 1 FROM admin.routes t JOIN admin.providers p ON p.id=ANY(t.providers) WHERE t.region=r.code AND t.step='reply' AND p.live IS NOT NULL) THEN PERFORM admin.refuse(409,'reply_needed'); END IF;
 END IF;
 UPDATE admin.regions x SET opened=wanted,changed_at=clock_timestamp() WHERE x.code=r.code;
 PERFORM admin.providers_changed();
 PERFORM admin.note(who,CASE WHEN wanted THEN 'region_open' ELSE 'region_close' END,r.code,reason,null);
END $$;
--> statement-breakpoint
-- The console server has looked at the address and locked the key. Without a new key the one from before stays, and opens
-- only for the address it was typed in for.
CREATE FUNCTION admin.save_provider(token text,target uuid,title text,kind text,speaks text,settings jsonb,why text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'ops'); reason text:=admin.because(why); p admin.providers; fresh jsonb:=settings; old jsonb;
BEGIN
 PERFORM admin.lock_providers();
 IF jsonb_typeof(settings) IS DISTINCT FROM 'object' OR length(btrim(coalesce(title,''))) NOT BETWEEN 1 AND 40 THEN PERFORM admin.refuse(400,'incomplete'); END IF;
 IF EXISTS(SELECT 1 FROM admin.providers x WHERE x.name=btrim(title) AND x.id IS DISTINCT FROM target) THEN PERFORM admin.refuse(409,'name_taken'); END IF;
 IF target IS NULL THEN
  INSERT INTO admin.providers(name,step,adapter,draft) VALUES(btrim(title),kind,speaks,fresh) RETURNING * INTO p;
 ELSE
  SELECT * INTO p FROM admin.providers x WHERE x.id=target;
  IF NOT FOUND THEN PERFORM admin.refuse(404,'no such provider'); END IF;
  IF p.step<>kind OR p.adapter<>speaks THEN PERFORM admin.refuse(400,'another kind'); END IF;
  old:=coalesce(p.draft,p.live);
  IF NOT fresh ? 'sealed' AND old ? 'sealed' THEN fresh:=fresh||jsonb_build_object('sealed',old->'sealed','key_tail',old->'key_tail','key_at',old->'key_at'); END IF;
  -- Set back to what is in use: nothing is left to do.
  UPDATE admin.providers x SET name=btrim(title),draft=CASE WHEN fresh=x.live THEN null ELSE fresh END,changed_at=clock_timestamp() WHERE x.id=target;
 END IF;
 PERFORM admin.note(who,CASE WHEN target IS NULL THEN 'provider_add' ELSE 'provider_edit' END,p.id::text,reason,
  jsonb_build_object('name',btrim(title),'step',kind,'settings',fresh-'sealed','before',old-'sealed','new_key',settings ? 'sealed'));
 RETURN p.id;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.check_provider(token text,target uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'ops'); p admin.providers; fresh uuid;
BEGIN
 SELECT * INTO p FROM admin.providers x WHERE x.id=target FOR UPDATE;
 IF NOT FOUND THEN PERFORM admin.refuse(404,'no such provider'); END IF;
 IF NOT coalesce(p.draft,p.live) ? 'sealed' THEN PERFORM admin.refuse(409,'key_needed'); END IF;
 -- Every try costs a little money.
 IF EXISTS(SELECT 1 FROM admin.provider_checks c WHERE c.provider=target AND c.finished_at IS NULL AND c.asked_at>clock_timestamp()-interval '1 minute')
  OR (SELECT count(*) FROM admin.provider_checks c WHERE c.asked_at>clock_timestamp()-interval '1 hour')>=30 THEN PERFORM admin.refuse(409,'too_many_checks'); END IF;
 INSERT INTO admin.provider_checks(provider,settings) VALUES(target,coalesce(p.draft,p.live)) RETURNING id INTO fresh;
 PERFORM admin.note(who,'provider_check',target::text,null,jsonb_build_object('name',p.name));
 RETURN fresh;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.enable_provider(token text,target uuid,why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'ops'); reason text:=admin.because(why); p admin.providers; r text;
BEGIN
 PERFORM admin.lock_providers();
 SELECT * INTO p FROM admin.providers x WHERE x.id=target;
 IF NOT FOUND THEN PERFORM admin.refuse(404,'no such provider'); END IF;
 IF p.draft IS NULL THEN PERFORM admin.refuse(409,'already so'); END IF;
 IF cardinality(admin.unknown_facts(p.draft))>0 THEN PERFORM admin.refuse(409,'facts_needed'); END IF;
 IF NOT EXISTS(SELECT 1 FROM admin.provider_checks c WHERE c.provider=target AND c.settings=p.draft AND c.result->>'ok'='true') THEN PERFORM admin.refuse(409,'check_needed'); END IF;
 FOR r IN SELECT t.region FROM admin.routes t WHERE target=ANY(t.providers) LOOP
  PERFORM admin.check_place(p.draft,r);
  IF p.step='reply' THEN PERFORM admin.check_reply(p.draft,coalesce(p.live,p.was,p.draft),r); END IF;
 END LOOP;
 UPDATE admin.providers x SET live=x.draft,draft=null,changed_at=clock_timestamp() WHERE x.id=target;
 PERFORM admin.providers_changed();
 PERFORM admin.note(who,'provider_enable',target::text,reason,jsonb_build_object('name',p.name,'settings',p.draft-'sealed','before',p.live-'sealed'));
END $$;
--> statement-breakpoint
-- At once, also while it is in use: that is what somebody does who thinks it leaks. What it was set to stays as a draft.
CREATE FUNCTION admin.disable_provider(token text,target uuid,why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'ops'); reason text:=admin.because(why); p admin.providers;
BEGIN
 PERFORM admin.lock_providers();
 SELECT * INTO p FROM admin.providers x WHERE x.id=target;
 IF NOT FOUND THEN PERFORM admin.refuse(404,'no such provider'); END IF;
 IF p.live IS NULL THEN PERFORM admin.refuse(409,'already so'); END IF;
 UPDATE admin.providers x SET draft=coalesce(x.draft,x.live),was=x.live,live=null,changed_at=clock_timestamp() WHERE x.id=target;
 PERFORM admin.providers_changed();
 PERFORM admin.note(who,'provider_disable',target::text,reason,jsonb_build_object('name',p.name,'regions',ARRAY(SELECT t.region FROM admin.routes t WHERE target=ANY(t.providers))));
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.remove_provider(token text,target uuid,why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'ops'); reason text:=admin.because(why); p admin.providers;
BEGIN
 PERFORM admin.lock_providers();
 SELECT * INTO p FROM admin.providers x WHERE x.id=target;
 IF NOT FOUND THEN PERFORM admin.refuse(404,'no such provider'); END IF;
 IF p.live IS NOT NULL OR EXISTS(SELECT 1 FROM admin.routes t WHERE target=ANY(t.providers)) THEN PERFORM admin.refuse(409,'in_use'); END IF;
 UPDATE admin.routes t SET previous=null WHERE target=ANY(t.previous);
 DELETE FROM admin.providers x WHERE x.id=target;
 PERFORM admin.note(who,'provider_remove',target::text,reason,jsonb_build_object('name',p.name));
END $$;
--> statement-breakpoint
-- `shown` is what the page showed as in use. Somebody else may have been faster. Wanting nothing at all gives the step
-- back to the settings file, which only the server's own region has.
CREATE FUNCTION admin.set_route(token text,region text,kind text,wanted uuid[],shown uuid[],why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'ops'); reason text:=admin.because(why); r admin.regions; now_used uuid[]; p admin.providers; old jsonb; file jsonb:=admin.reported(); n integer:=coalesce(cardinality(wanted),0);
BEGIN
 PERFORM admin.lock_providers();
 SELECT * INTO r FROM admin.regions x WHERE x.code=region;
 IF NOT FOUND THEN PERFORM admin.refuse(404,'no such region'); END IF;
 IF kind IS NULL OR kind NOT IN ('reply','speech','hearing') OR (kind='reply' AND wanted IS NOT NULL AND n<>1) OR (kind='hearing' AND n>1) OR n>5
  OR n<>(SELECT count(DISTINCT x) FROM unnest(wanted) x) THEN PERFORM admin.refuse(400,'incomplete'); END IF;
 SELECT t.providers INTO now_used FROM admin.routes t WHERE t.region=r.code AND t.step=kind;
 IF now_used IS DISTINCT FROM shown THEN PERFORM admin.refuse(409,'changed_meanwhile'); END IF;
 IF now_used IS NOT DISTINCT FROM wanted THEN PERFORM admin.refuse(409,'already so'); END IF;
 IF wanted IS NULL THEN
  IF r.code IS DISTINCT FROM file->>'region' THEN PERFORM admin.refuse(409,'not_own_region'); END IF;
  IF kind='reply' AND admin.real_people(r.code) THEN
   SELECT coalesce(x.live,x.was,x.draft) INTO old FROM admin.providers x WHERE x.id=now_used[1];
   IF NOT coalesce(file->'evaluated'->r.code ? (file->'steps'->'reply'->>'model'),false) THEN PERFORM admin.refuse(409,'not_evaluated'); END IF;
   IF old->>'base_url' IS DISTINCT FROM file->'steps'->'reply'->>'address' THEN PERFORM admin.refuse(409,'consent_needed'); END IF;
  END IF;
  DELETE FROM admin.routes t WHERE t.region=r.code AND t.step=kind;
  PERFORM admin.providers_changed();
  PERFORM admin.note(who,'route_set',r.code,reason,jsonb_build_object('step',kind,
   'from',(SELECT jsonb_agg(x.name) FROM admin.providers x WHERE x.id=ANY(now_used)),'to','.env'));
  RETURN;
 END IF;
 IF n<>(SELECT count(*) FROM admin.providers x WHERE x.id=ANY(wanted) AND x.step=kind AND x.live IS NOT NULL) THEN PERFORM admin.refuse(409,'not_enabled'); END IF;
 -- A saved voice names its service, so a region can have each service once.
 IF n<>(SELECT count(DISTINCT CASE WHEN kind='speech' THEN x.adapter ELSE x.id::text END) FROM admin.providers x WHERE x.id=ANY(wanted)) THEN PERFORM admin.refuse(409,'same_service'); END IF;
 FOR p IN SELECT * FROM admin.providers x WHERE x.id=ANY(wanted) LOOP
  PERFORM admin.check_place(p.live,r.code);
  IF kind='reply' THEN
   SELECT coalesce(x.live,x.was,x.draft) INTO old FROM admin.providers x WHERE x.id=now_used[1];
   PERFORM admin.check_reply(p.live,old,r.code);
  END IF;
 END LOOP;
 INSERT INTO admin.routes AS t(region,step,providers) VALUES(r.code,kind,wanted)
  ON CONFLICT ON CONSTRAINT routes_pkey DO UPDATE SET previous=t.providers,providers=excluded.providers,changed_at=clock_timestamp();
 PERFORM admin.providers_changed();
 PERFORM admin.note(who,'route_set',r.code,reason,jsonb_build_object('step',kind,
  'from',(SELECT jsonb_agg(x.name) FROM admin.providers x WHERE x.id=ANY(now_used)),'to',(SELECT jsonb_agg(x.name) FROM admin.providers x WHERE x.id=ANY(wanted))));
END $$;
--> statement-breakpoint
-- The one without a region stays for the version before this one, which a rollback goes back to.
CREATE FUNCTION admin.invite(token text,allowed integer,days integer,place text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE made jsonb:=admin.invite(token,allowed,days);
BEGIN
 IF place IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM admin.regions r WHERE r.code=place AND r.opened) THEN PERFORM admin.refuse(409,'region_closed'); END IF;
  UPDATE admin.invitations i SET region=place WHERE i.id=(made->>'id')::uuid;
 END IF;
 RETURN made;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.invitation_regions(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin');
BEGIN
 RETURN jsonb_build_object('open',(SELECT coalesce(jsonb_agg(jsonb_build_object('code',r.code,'name',r.name) ORDER BY r.code),'[]'::jsonb) FROM admin.regions r WHERE r.opened),
  'given',(SELECT coalesce(jsonb_object_agg(i.id,i.region),'{}'::jsonb) FROM admin.invitations i WHERE i.region IS NOT NULL));
END $$;
--> statement-breakpoint
-- What trying a service cost belongs in the same sum.
CREATE OR REPLACE FUNCTION admin.usage(token text,days integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'ops'); since timestamptz:=clock_timestamp()-least(greatest(coalesce(days,30),1),92)*interval '1 day';
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.day DESC,x.model,x.speech),'[]'::jsonb) FROM (
  SELECT to_char(c.reserved_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') AS day,c.version AS model,c.purpose='speech' AS speech,
   count(*) FILTER (WHERE c.outcome NOT IN ('started','unknown','cancelled')) AS calls,
   coalesce(sum(c.input_tokens),0) AS input_tokens,coalesce(sum(c.output_tokens),0) AS output_tokens,coalesce(sum(c.characters),0) AS characters,
   count(*) FILTER (WHERE c.outcome='success' AND c.input_tokens IS NULL AND c.characters IS NULL) AS uncounted,
   count(*) FILTER (WHERE c.outcome='unknown' OR (c.outcome='started' AND c.reserved_at<clock_timestamp()-interval '30 seconds')) AS unknown
  FROM public.call_attempts c WHERE c.reserved_at>since AND split_part(c.version,'/',1) IN ('openai','aliyun','minimax','external') GROUP BY 1,2,3
  UNION ALL
  SELECT to_char(k.asked_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD'),k.result->>'version',p.step='speech',count(*) FILTER (WHERE k.finished_at IS NOT NULL),
   coalesce(sum((k.result->>'input')::bigint),0),coalesce(sum((k.result->>'output')::bigint),0),coalesce(sum((k.result->>'characters')::bigint),0),
   count(*) FILTER (WHERE k.result->>'ok'='true' AND NOT k.result ?| ARRAY['input','characters']),count(*) FILTER (WHERE k.finished_at IS NULL)
  FROM admin.provider_checks k JOIN admin.providers p ON p.id=k.provider WHERE k.asked_at>since AND k.result ? 'version' GROUP BY 1,2,3) x);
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
 -- The same goes for a service that was stopped after the backup, maybe because it leaked. Nothing is sent to any that
 -- was set up in the console until somebody turns it on again.
 UPDATE admin.providers SET draft=coalesce(draft,live),was=live,live=null WHERE live IS NOT NULL;
 UPDATE admin.regions SET opened=false WHERE opened;
 PERFORM admin.providers_changed();
 UPDATE public.local_credentials SET temporary='used' WHERE temporary='issued';
 PERFORM admin.command('restore',null,null);
END $$;
--> statement-breakpoint
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA admin FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION admin.provider_setup(text),admin.save_region(text,text,text,text[],text[],text,text,date,text),admin.open_region(text,text,boolean,text),
 admin.save_provider(text,uuid,text,text,text,jsonb,text),admin.check_provider(text,uuid),admin.enable_provider(text,uuid,text),admin.disable_provider(text,uuid,text),
 admin.remove_provider(text,uuid,text),admin.set_route(text,text,text,uuid[],uuid[],text),admin.invite(text,integer,integer,text),admin.invitation_regions(text)
 TO momo_console;
