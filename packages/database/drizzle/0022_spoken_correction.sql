ALTER TABLE "memory_items" DROP CONSTRAINT "memory_kind";--> statement-breakpoint
ALTER TABLE "memory_items" DROP CONSTRAINT "memory_state";--> statement-breakpoint
ALTER TABLE "memory_items" DROP CONSTRAINT "memory_subject_kind";--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_kind" CHECK ("memory_items"."kind" in ('fact','event','habit','person','trait','told','note','correction'));--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_state" CHECK (("memory_items"."kind" = 'fact' and "memory_items"."state" in ('pending','confirmed','blocked','ended') and "memory_items"."valid_from" is not null) or ("memory_items"."kind" not in ('fact','note') and "memory_items"."state" in ('proposed','confirmed','rejected','withdrawn','ended','superseded','blocked')) or ("memory_items"."kind" in ('trait','told','correction') and "memory_items"."state" = 'collecting') or ("memory_items"."kind" = 'note' and "memory_items"."state" in ('kept','held')) or ("memory_items"."kind" = 'event' and "memory_items"."state" = 'held'));--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_subject_kind" CHECK ("memory_items"."subject_id" is null or "memory_items"."kind" in ('person','correction'));--> statement-breakpoint
-- A backup may be older than a correction and would bring the wrong value back. The register names what was corrected,
-- never what it says, so a restore can take the old version out of use (MOMO-US-119).
CREATE OR REPLACE FUNCTION recovery.capture() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE entry text; n bigint; hash text;
BEGIN
 IF TG_TABLE_NAME='deletions' THEN
  entry := jsonb_build_object('op','erase','data',to_jsonb(NEW))::text;
 ELSIF TG_NAME='record_corrected' THEN
  entry := jsonb_build_object('op','corrected','data',jsonb_build_object('user_id',NEW.user_id,'item',coalesce(NEW.subject_id,NEW.id)))::text;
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
CREATE TRIGGER record_corrected AFTER UPDATE OF state ON memory_items FOR EACH ROW
 WHEN (OLD.state IS DISTINCT FROM NEW.state AND ((NEW.kind='correction' AND NEW.state='confirmed') OR NEW.state='held')) EXECUTE FUNCTION recovery.capture();
--> statement-breakpoint
-- What is out of use is still there, so staff who may read an account see it too.
CREATE OR REPLACE FUNCTION admin.chat_memory(token text,view uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE account text:=admin.chat_account(token,view);
BEGIN
 RETURN jsonb_build_object('enabled',(SELECT a.memory FROM public.accounts a WHERE a.user_id=account),
  'items',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',m.kind,'key',m.key,'value',m.value,'proposal',m.proposal,
    'state',CASE WHEN m.state IN ('confirmed','kept') THEN 'confirmed' ELSE 'pending' END,'source',m.source_no,'at',m.created_at,'until',m.valid_until) ORDER BY m.kind,m.source_no,m.id),'[]'::jsonb)
   FROM public.memory_items m WHERE m.user_id=account AND m.state IN ('confirmed','kept','pending','proposed','collecting','held') AND coalesce(m.value,m.proposal::text) IS NOT NULL),
  'people',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.name,'relation',p.relation,'aliases',p.aliases,'profile',p.profile) ORDER BY p.created_at,p.id),'[]'::jsonb)
   FROM public.manual_people p WHERE p.user_id=account AND p.state='confirmed'));
END $$;
