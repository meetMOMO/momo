ALTER TABLE "call_attempts" DROP CONSTRAINT "valid_outcome";--> statement-breakpoint
ALTER TABLE "call_attempts" ADD COLUMN "input_tokens" integer;--> statement-breakpoint
ALTER TABLE "call_attempts" ADD COLUMN "output_tokens" integer;--> statement-breakpoint
ALTER TABLE "call_attempts" ADD CONSTRAINT "valid_tokens" CHECK ("call_attempts"."input_tokens" >= 0 and "call_attempts"."output_tokens" >= 0);--> statement-breakpoint
ALTER TABLE "call_attempts" ADD CONSTRAINT "valid_outcome" CHECK ("call_attempts"."outcome" in ('started','success','failed','blocked','cancelled','unknown'));
--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. Server profile and per-step models, MOMO-US-401 and 408 (2026-12-22).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- A login on the server stays valid while it is used, so the API may move its end. It still cannot move a login to
-- another account or bring back one that was removed.
GRANT UPDATE (expires) ON login_sessions TO momo_api;
--> statement-breakpoint
-- Counts input checks an outside service refused because of the content, apart from errors and timeouts.
CREATE OR REPLACE FUNCTION screening_health(window_seconds integer) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT jsonb_build_object(
  'total',count(*),
  'timeout',count(*) filter(where screen='fault:timeout'),
  'error',count(*) filter(where screen='fault:error'),
  'indeterminate',count(*) filter(where screen='fault:indeterminate'),
  'budget',count(*) filter(where screen='fault:budget'),
  'blocked',count(*) filter(where screen='fault:blocked'),
  'keywordOnly',count(*) filter(where screen like 'fault:%' and kind='crisis'),
  'other',count(*) filter(where kind='other'))
 FROM turns WHERE screen IS NOT NULL AND received_at > now() - make_interval(secs => greatest(window_seconds, 1))
$$;
