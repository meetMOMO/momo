-- The offline archive operator must verify the storage inventory before recording its evidence.
-- Neither the API role nor the queue consumer may close an archive task directly.
CREATE TABLE recovery.archive_receipts (
 deletion_id uuid PRIMARY KEY REFERENCES deletions(id),
 head_seq bigint NOT NULL,head_digest text NOT NULL,
 inventory_digest text NOT NULL CHECK(inventory_digest ~ '^[a-f0-9]{64}$'),
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
--> statement-breakpoint
CREATE FUNCTION recovery.finish_archive(target uuid,checkpoint bigint,chain text,inventory text) RETURNS boolean
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM recovery.journal j JOIN recovery.journal e ON e.seq<=j.seq
 WHERE j.seq=checkpoint AND j.digest=chain AND (e.record::jsonb)->>'op'='erase' AND (e.record::jsonb)#>>'{data,id}'=target::text)
 THEN RETURN false; END IF;
 IF (SELECT count(*) FROM outbox WHERE reference=target AND operation IN ('external','online') AND state='done' AND (operation='online' OR receipt IS NOT NULL))<>2 THEN RETURN false; END IF;
 INSERT INTO recovery.archive_receipts(deletion_id,head_seq,head_digest,inventory_digest)
 VALUES(target,checkpoint,chain,inventory) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE outbox SET state='done',completed_at=clock_timestamp(),receipt=inventory,lease_until=null WHERE operation='backup' AND reference=target AND state='queued';
 IF NOT FOUND THEN RAISE EXCEPTION 'invalid archive state'; END IF;
 RETURN true;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION recovery.finish_archive(uuid,bigint,text,text) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION recovery.guard_archive() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF (NEW.operation='backup' OR (TG_OP='UPDATE' AND OLD.operation='backup')) AND current_user IN ('ember_api','ember_worker') THEN
   IF TG_OP='UPDATE' OR NEW.state<>'queued' OR NEW.receipt IS NOT NULL THEN RAISE EXCEPTION 'archive evidence required'; END IF;
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER require_archive_proof BEFORE INSERT OR UPDATE ON outbox FOR EACH ROW EXECUTE FUNCTION recovery.guard_archive();
