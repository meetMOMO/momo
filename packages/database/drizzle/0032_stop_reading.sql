-- Maintained by hand. Stopping a service that reads aloud also ends the agreements to it, MOMO-US-511 (2026-12-31).
-- Only additions, so a program from before this still runs on the database after a rollback (MOMO-US-402).

-- The host of an address the way an account keeps it: in small letters and without the usual port.
CREATE FUNCTION admin.host_of(address text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT regexp_replace(lower(substring(address from '^https?://[^/]+')),'^(https://.*):443$|^(http://.*):80$','\1\2')
$$;
--> statement-breakpoint
-- An account agrees to an address, and the address is still the same when a stopped service starts again. It may have been
-- stopped because it leaked, so everybody it read to picks a voice and agrees again. Only the host is compared: an account
-- keeps another path for Bailian than the console does. Where the same company goes on reading, set up a second time or in
-- the settings file, nothing ends.
CREATE FUNCTION admin.stop_reading() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE host text:=admin.host_of(coalesce(OLD.live,OLD.was)->>'base_url'); file jsonb:=admin.reported(); silent text[];
BEGIN
 SELECT array_agg(r.code) INTO silent FROM admin.regions r WHERE CASE
  WHEN EXISTS(SELECT 1 FROM admin.routes t WHERE t.region=r.code AND t.step='speech') THEN
   NOT EXISTS(SELECT 1 FROM admin.routes t JOIN admin.providers p ON p.id=ANY(t.providers)
    WHERE t.region=r.code AND t.step='speech' AND p.adapter=OLD.adapter AND admin.host_of(p.live->>'base_url')=host)
  WHEN r.code=file->>'region' THEN
   (host IN (admin.host_of(file#>>'{steps,speech_minimax,address}'),admin.host_of(file#>>'{steps,speech_aliyun,address}'))) IS NOT TRUE
  ELSE true END;
 WITH ended AS (
  UPDATE public.accounts a SET speech=false,speech_target=null,speech_version=a.speech_version+1
   WHERE a.speech AND admin.host_of(a.speech_target)=host
    AND CASE a.region WHEN 'unknown' THEN file->>'region' ELSE a.region END=ANY(silent) RETURNING a.user_id)
 -- A call has the sound before it plays it, and looks here whether it may go on (MOMO-US-603).
 UPDATE public.audio_requests q SET revoked_at=clock_timestamp() FROM ended e WHERE q.user_id=e.user_id AND q.revoked_at IS NULL;
 RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION admin.host_of(text),admin.stop_reading() FROM PUBLIC;
--> statement-breakpoint
-- On the table, because a restored backup stops services as well.
CREATE TRIGGER stop_reading AFTER UPDATE OF live ON admin.providers FOR EACH ROW
 WHEN (OLD.step='speech' AND OLD.live IS NOT NULL AND NEW.live IS NULL) EXECUTE FUNCTION admin.stop_reading();
--> statement-breakpoint
-- Once more before it starts again, for whoever agreed in the moment it was stopped, or was stopped before this was here.
CREATE TRIGGER start_reading BEFORE UPDATE OF live ON admin.providers FOR EACH ROW
 WHEN (OLD.step='speech' AND OLD.live IS NULL AND OLD.was IS NOT NULL AND NEW.live IS NOT NULL) EXECUTE FUNCTION admin.stop_reading();
