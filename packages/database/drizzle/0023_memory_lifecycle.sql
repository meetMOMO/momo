-- What rests on a message that was deleted, as opposed to one that only lost its text after 90 days: that one is in no
-- deletion and its conversation is still open. A version that does not know notes or corrections leaves such rows (MOMO-US-115, 119).
CREATE VIEW memory_left_over WITH (security_invoker=true) AS
 SELECT DISTINCT m.user_id,coalesce(m.subject_id,m.id) AS id FROM memory_items m
  JOIN turns t ON t.id=m.turn_id JOIN conversations c ON c.id=t.conversation_id
  WHERE (m.kind='note' OR (m.kind='correction' AND m.state='confirmed'))
   AND (c.revoked_at IS NOT NULL OR EXISTS (SELECT 1 FROM deletions d WHERE d.user_id=t.user_id AND t.source_no=ANY(d.sources)));
--> statement-breakpoint
GRANT SELECT ON memory_left_over TO momo_api, momo_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION maintain_retention() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE gone uuid[];
BEGIN
 UPDATE exports SET body=null,revoked_at=now() WHERE expires_at<=now() AND revoked_at IS NULL;
 DELETE FROM login_sessions WHERE expires<=now();
 UPDATE outbox SET state='cancelled',lease_until=null WHERE operation='export' AND state in ('queued','processing','failed') AND reference IN (SELECT id FROM exports WHERE revoked_at IS NOT NULL);
 UPDATE memory_items SET state='blocked' WHERE kind='fact' AND state='pending' AND created_at<now()-interval '24 hours';
 -- The structured, consented fact has its own retention period. Erase only the original text.
 WITH expired AS (UPDATE turns SET state='removed',input=null,reply=null,removed_at=now(),lease_until=null
  WHERE received_at<=now()-interval '90 days' AND state<>'removed' RETURNING conversation_id)
 UPDATE conversations SET revision=revision+1 WHERE id IN (select conversation_id from expired);
 UPDATE outbox SET state='cancelled',lease_until=null WHERE operation IN ('memory','reflect') AND state IN ('queued','processing','failed') AND reference IN (SELECT id FROM turns WHERE state='removed');
 -- What a deletion or a deleted conversation left behind while a version ran that does not know it, with the replies that
 -- used it and a plan with a new date that came from it.
 WITH RECURSIVE left_over AS (SELECT id FROM memory_left_over
  UNION SELECT m.id FROM memory_items m JOIN left_over l ON m.kind='event' AND m.proposal->>'replaces'=l.id::text)
 SELECT array_agg(id) INTO gone FROM left_over;
 IF gone IS NOT NULL THEN
  WITH used AS (UPDATE turns SET state='removed',input=null,reply=null,removed_at=now(),lease_until=null,used_keys='{}',context_sources='{}'
   WHERE state<>'removed' AND used_keys && (SELECT array_agg(kind||':'||id) FROM unnest(gone) id CROSS JOIN unnest(ARRAY['event','person','note']) kind) RETURNING conversation_id)
  UPDATE conversations SET revision=revision+1 WHERE id IN (SELECT conversation_id FROM used);
  DELETE FROM memory_items WHERE id=ANY(gone);
 END IF;
 -- An undecided proposal needs its source. A confirmed one keeps its own period, like a fact.
 UPDATE memory_items SET state='blocked',proposal=null WHERE kind<>'fact' AND (state='proposed' OR (kind='told' AND state='collecting')) AND turn_id IN (SELECT id FROM turns WHERE state='removed');
 -- It also needs the consent and data versions it was made under: under others nobody sees it or can decide on it. A
 -- trait goes back to its evidence.
 UPDATE memory_items m SET state=CASE m.kind WHEN 'trait' THEN 'collecting' ELSE 'blocked' END,proposal=null
  WHERE m.kind<>'fact' AND (m.state='proposed' OR (m.kind='told' AND m.state='collecting'))
  AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.user_id=m.user_id AND a.memory_version=m.consent_version AND a.data_version=m.data_version);
 -- The same for a correction nobody answered. It also needs the thing it is about, unchanged. Nothing of it stays.
 DELETE FROM memory_items c WHERE c.kind='correction' AND c.state='collecting' AND (c.turn_id IN (SELECT id FROM turns WHERE state='removed')
  OR NOT EXISTS (SELECT 1 FROM accounts a WHERE a.user_id=c.user_id AND a.memory_version=c.consent_version AND a.data_version=c.data_version)
  OR NOT EXISTS (SELECT 1 FROM memory_items m WHERE m.id=c.subject_id AND m.state IN ('confirmed','kept') AND m.revision=(c.proposal->>'revision')::int));
 -- Evidence still being collected for a trait expires with any of its sources (MOMO-US-111).
 UPDATE memory_items m SET state='blocked',proposal=null WHERE m.kind='trait' AND m.state IN ('collecting','proposed')
  AND EXISTS (SELECT 1 FROM memory_sources s JOIN turns t ON t.id=s.turn_id WHERE s.item_id=m.id AND t.state='removed');
 DELETE FROM reply_feedback WHERE turn_id IN (SELECT id FROM turns WHERE state='removed');
 DELETE FROM audio_requests WHERE expires_at<=now();
END $$;
--> statement-breakpoint
-- A correction still waiting for an answer is about a thing in use. Once that is withdrawn, ended, replaced or put on
-- hold, it can only fail, whichever version changed the thing.
CREATE FUNCTION drop_open_corrections() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 DELETE FROM memory_items WHERE subject_id=NEW.id AND kind='correction' AND state='collecting';
 RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER memory_out_of_use AFTER UPDATE OF state ON memory_items FOR EACH ROW
 WHEN (NEW.kind IN ('event','person','note') AND OLD.state IN ('confirmed','kept') AND NEW.state NOT IN ('confirmed','kept')) EXECUTE FUNCTION drop_open_corrections();
--> statement-breakpoint
-- The register says what became of a thing, never what it says: gone, on hold, or in use again as it was.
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
DROP TRIGGER record_corrected ON memory_items;
--> statement-breakpoint
-- A fact that a newer one replaced was true in its time. Only one that was wrong has `retracted`.
CREATE TRIGGER record_corrected AFTER UPDATE OF state, retracted ON memory_items FOR EACH ROW
 WHEN ((NEW.kind='correction' AND NEW.state='confirmed' AND OLD.state<>'confirmed')
  OR (NEW.kind='fact' AND NEW.retracted IS NOT NULL AND NEW.value IS DISTINCT FROM OLD.value)
  OR (NEW.state='held' AND OLD.state<>'held')
  OR (OLD.state='held' AND NEW.state IN ('confirmed','kept') AND NEW.value IS NOT DISTINCT FROM OLD.value AND NEW.proposal IS NOT DISTINCT FROM OLD.proposal))
 EXECUTE FUNCTION recovery.capture();
--> statement-breakpoint
CREATE TRIGGER record_dropped AFTER DELETE ON memory_items FOR EACH ROW WHEN (OLD.state='held') EXECUTE FUNCTION recovery.capture();
