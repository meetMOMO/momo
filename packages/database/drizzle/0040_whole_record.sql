ALTER TABLE "registrations" ADD COLUMN "contact_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "contact_check" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE POLICY "worker_checks" ON "local_credentials" AS PERMISSIVE FOR SELECT TO "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), ''));
--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. What the page promises about somebody's data holds, MOMO-US-103 and 404 (2027-01-01).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────

-- ── The export, MOMO-US-103 ──
-- The worker writes the file. It may read what the user wrote in the settings of their Momo and what they call their
-- logins, and nothing else of either.
GRANT SELECT (user_id,agent_profile) ON relations TO momo_worker;
--> statement-breakpoint
GRANT SELECT (user_id,client,name,created_at,last_used,expires) ON login_sessions TO momo_worker;
--> statement-breakpoint

-- ── The emergency contact can be replaced, MOMO-US-404 ──
GRANT UPDATE (contact_name,contact_phone,contact_changed_at,contact_check) ON registrations TO momo_api;
--> statement-breakpoint
-- As in 0036, and when the person replaced the contact. `check`: an older backup came back since, and they have not said
-- yet whether this is still the one. Whoever is about to call wants to know both.
CREATE OR REPLACE FUNCTION admin.read_case(token text,view uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty'); item uuid:=admin.view_subject(who,'contact',view)::uuid;
BEGIN
 RETURN (SELECT jsonb_build_object('case',item,'account',substr(s.user_id,7),'deleted',a.deleted_at IS NOT NULL,
   'contact',CASE WHEN r.contact_name IS NULL THEN null ELSE jsonb_build_object('name',r.contact_name,'phone',r.contact_phone,
     'changed_at',r.contact_changed_at,'check',r.contact_check) END,
   'notices',admin.case_notices(item)) FROM public.safety_cases s JOIN public.accounts a ON a.user_id=s.user_id
   LEFT JOIN public.registrations r ON r.user_id=s.user_id WHERE s.turn_id=item);
END $$;
--> statement-breakpoint
-- As in 0025, and that the contact was replaced. Never by whom: the register outlives the deletion of everything. For the
-- same reason a colour the user wrote is no longer in it, only that it changed (MOMO-US-103).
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
   'user_id',NEW.user_id,'agent_version',NEW.agent_version))::text;
 ELSIF TG_TABLE_NAME='registrations' THEN
  entry := jsonb_build_object('op','contact','data',jsonb_build_object('user_id',NEW.user_id))::text;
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
CREATE TRIGGER record_contact AFTER UPDATE OF contact_name,contact_phone ON registrations FOR EACH ROW
 WHEN ((OLD.contact_name,OLD.contact_phone) IS DISTINCT FROM (NEW.contact_name,NEW.contact_phone)) EXECUTE FUNCTION recovery.capture();
--> statement-breakpoint

-- ── No colour in the register of deletions, MOMO-US-103 ──
-- The entries from before lose the words. Their digest stays as it was: the entries after them stand on it, and so do the
-- backups and the copy away from this server. `cleaned` says why it no longer fits, see checkRegister in recovery.ts.
UPDATE recovery.journal SET record=jsonb_build_object('op','agent-color','cleaned',true,'data',(record::jsonb->'data')-'profile')::text
 WHERE record::jsonb->>'op'='agent-color' AND record::jsonb->'data' ? 'profile';
--> statement-breakpoint

-- ── Nothing is left of an account that deleted everything, MOMO-US-103 ──
-- The worker checks that. Of these it may see whether there is a row, and nothing in it.
GRANT SELECT (user_id) ON local_credentials, emotion_changes, devices TO momo_worker;
--> statement-breakpoint
-- What Momo asked first was only hidden when everything was deleted, though without its words. It goes too, also for those
-- who did so before this.
DELETE FROM greetings g USING accounts a WHERE a.user_id=g.user_id AND a.deleted_at IS NOT NULL;
