-- The head row serializes committed changes without leaving sequence holes on rollback.
-- Replicate the register and its trusted head independently of application snapshots.
CREATE SCHEMA recovery;
--> statement-breakpoint
CREATE TABLE recovery.head (singleton boolean PRIMARY KEY CHECK(singleton),seq bigint NOT NULL,digest text NOT NULL);
--> statement-breakpoint
INSERT INTO recovery.head VALUES(true,0,'genesis');
--> statement-breakpoint
CREATE TABLE recovery.journal (seq bigint PRIMARY KEY,record text NOT NULL,digest text NOT NULL);
--> statement-breakpoint
CREATE FUNCTION recovery.capture() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE entry text; n bigint; hash text;
BEGIN
 IF TG_TABLE_NAME='deletions' THEN
  entry := jsonb_build_object('op','erase','data',to_jsonb(NEW))::text;
 ELSIF TG_TABLE_NAME='conversations' THEN
  entry := jsonb_build_object('op','revoke','data',jsonb_build_object('user_id',NEW.user_id,'id',NEW.id))::text;
 ELSE
  entry := jsonb_build_object('op','access','data',jsonb_build_object('user_id',NEW.user_id,
    'memory',NEW.memory,'memory_version',NEW.memory_version,'paused_at',NEW.paused_at,
    'speech',NEW.speech,'speech_version',NEW.speech_version,'greeting',NEW.greeting,
    'greeting_version',NEW.greeting_version,'deleted_at',NEW.deleted_at))::text;
 END IF;
 UPDATE recovery.head SET seq=seq+1,digest=encode(sha256(convert_to(digest||':'||(seq+1)::text||':'||entry,'UTF8')),'hex')
 RETURNING seq,digest INTO STRICT n,hash;
 INSERT INTO recovery.journal VALUES(n,entry,hash);
 RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION recovery.capture() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER record_erasure AFTER INSERT ON deletions FOR EACH ROW EXECUTE FUNCTION recovery.capture();
--> statement-breakpoint
CREATE TRIGGER record_revoke AFTER UPDATE OF revoked_at ON conversations FOR EACH ROW WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL) EXECUTE FUNCTION recovery.capture();
--> statement-breakpoint
CREATE TRIGGER record_access AFTER UPDATE OF memory_version,paused_at,speech_version,greeting_version,deleted_at ON accounts
FOR EACH ROW WHEN ((OLD.memory_version,OLD.paused_at,OLD.speech_version,OLD.greeting_version,OLD.deleted_at) IS DISTINCT FROM
 (NEW.memory_version,NEW.paused_at,NEW.speech_version,NEW.greeting_version,NEW.deleted_at)) EXECUTE FUNCTION recovery.capture();
