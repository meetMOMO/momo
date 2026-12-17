ALTER TABLE "turns" ADD COLUMN "timings" jsonb;--> statement-breakpoint
-- Aggregates only: no input, account, conversation or turn identifiers leave this function. The total runs from
-- the start of the input check (before registration) to commit; delivery over SSE and GET is measured by clients.
CREATE FUNCTION latency_health(window_seconds integer) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 WITH w AS (
  SELECT coalesce((timings->>'screen')::integer, 0) + round(extract(epoch FROM committed_at - received_at) * 1000)::integer AS total,
   (timings->>'screen')::integer AS screen, (timings->>'queue')::integer AS queue, (timings->>'context')::integer AS context,
   (timings->>'intent')::integer AS intent, (timings->>'generation')::integer AS generation, (timings->>'review')::integer AS review
  FROM turns
  WHERE state = 'committed' AND kind = 'normal' AND timings IS NOT NULL
   AND committed_at > now() - make_interval(secs => greatest(window_seconds, 1))
 )
 SELECT jsonb_build_object(
  'count', count(*),
  'p50Ms', coalesce(percentile_disc(0.5) WITHIN GROUP (ORDER BY total), 0),
  'p95Ms', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY total), 0),
  'stagesP95', jsonb_build_object(
   'screen', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY screen), 0),
   'queue', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY queue), 0),
   'context', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY context), 0),
   'intent', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY intent), 0),
   'generation', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY generation), 0),
   'review', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY review), 0)))
 FROM w
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION latency_health(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION latency_health(integer) TO momo_worker;
