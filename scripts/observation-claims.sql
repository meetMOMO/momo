-- Only for the isolated, synthetic observation database. Never part of app migrations.
BEGIN;
CREATE SCHEMA IF NOT EXISTS observation;
CREATE TABLE IF NOT EXISTS observation.repeat_claims (
  at_time timestamptz NOT NULL,
  kind text NOT NULL CHECK (kind IN ('expiredLease', 'requeued', 'unknown'))
);
GRANT USAGE ON SCHEMA observation TO ember_worker;
GRANT SELECT ON observation.repeat_claims TO ember_worker;

-- Record transitions in the same transaction as the claim. A rollback leaves no trace.
-- No account, event, reference, payload or receipt is copied into this table.
CREATE OR REPLACE FUNCTION observation.track_claim() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  claimed_at timestamptz := clock_timestamp();
BEGIN
  INSERT INTO observation.repeat_claims (at_time, kind) VALUES (claimed_at,
    CASE WHEN OLD.state = 'processing' AND OLD.lease_until <= claimed_at THEN 'expiredLease'
         WHEN OLD.state = 'queued' THEN 'requeued'
         ELSE 'unknown' END);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION observation.track_claim() FROM PUBLIC;
CREATE OR REPLACE TRIGGER observe_repeat_claim AFTER UPDATE OF claim_no ON public.outbox
  FOR EACH ROW WHEN (OLD.claim_no > 0 AND NEW.claim_no = OLD.claim_no + 1 AND NEW.state = 'processing')
  EXECUTE FUNCTION observation.track_claim();
COMMIT;
