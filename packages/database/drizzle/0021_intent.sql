ALTER TABLE "turns" ADD COLUMN "intent" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "intent_source" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "intent_confidence" real;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "intent_version" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "intent_ms" integer;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "valid_intent" CHECK (("turns"."intent" is null and "turns"."intent_source" is null) or ("turns"."intent" in ('share','vent','advice','recall','plan','correct','task','other') and "turns"."intent_source" in ('rule','model','fallback','fault:timeout','fault:error','fault:invalid')));--> statement-breakpoint
-- A removed turn keeps no derived label. One trigger covers every removal path (deletion, revocation, retention).
CREATE FUNCTION clear_turn_intent() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog,public AS $$
BEGIN
 NEW.intent := null; NEW.intent_source := null; NEW.intent_confidence := null; NEW.intent_version := null; NEW.intent_ms := null;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER clear_removed_intent BEFORE UPDATE ON turns FOR EACH ROW WHEN (NEW.state = 'removed' AND NEW.intent_source IS NOT NULL) EXECUTE FUNCTION clear_turn_intent();
--> statement-breakpoint
-- Aggregates only: no input, account, conversation or turn identifiers leave this function.
CREATE FUNCTION intent_health(window_seconds integer) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT jsonb_build_object(
  'total',count(*),
  'rule',count(*) filter(where intent_source='rule'),
  'model',count(*) filter(where intent_source='model'),
  'fallback',count(*) filter(where intent_source='fallback'),
  'timeout',count(*) filter(where intent_source='fault:timeout'),
  'error',count(*) filter(where intent_source='fault:error'),
  'invalid',count(*) filter(where intent_source='fault:invalid'),
  'p95Ms',coalesce(percentile_disc(0.95) within group (order by intent_ms) filter(where intent_source<>'rule'),0),
  'labels',coalesce((select jsonb_object_agg(label,n) from (select intent as label,count(*) as n from turns
    where intent IS NOT NULL AND received_at > now() - make_interval(secs => greatest(window_seconds, 1)) group by intent) l),'{}'::jsonb))
 FROM turns WHERE intent_source IS NOT NULL AND received_at > now() - make_interval(secs => greatest(window_seconds, 1))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION intent_health(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION intent_health(integer) TO momo_worker;
