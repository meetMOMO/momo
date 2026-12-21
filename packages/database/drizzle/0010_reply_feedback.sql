CREATE TABLE "reply_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"turn_id" uuid NOT NULL,
	"category" text NOT NULL,
	"appeal" boolean DEFAULT false NOT NULL,
	"note" text,
	"improvement" text,
	"redaction" text,
	"consent_at" timestamp with time zone,
	"build" text,
	"model" text,
	"persona" text,
	"policy" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reply_feedback_user_id_turn_id_unique" UNIQUE("user_id","turn_id"),
	CONSTRAINT "feedback_category" CHECK ("reply_feedback"."category" in ('wrong_memory','inappropriate','too_forward','wrong_tone')),
	CONSTRAINT "feedback_appeal" CHECK (not "reply_feedback"."appeal" or ("reply_feedback"."category" = 'inappropriate' and "reply_feedback"."note" is null)),
	CONSTRAINT "feedback_note" CHECK ("reply_feedback"."note" is null or char_length("reply_feedback"."note") between 1 and 500),
	CONSTRAINT "feedback_improvement" CHECK (("reply_feedback"."improvement" is null and "reply_feedback"."redaction" is null and "reply_feedback"."consent_at" is null) or ("reply_feedback"."improvement" is not null and "reply_feedback"."redaction" is not null and "reply_feedback"."consent_at" is not null and "reply_feedback"."note" is not null))
);
--> statement-breakpoint
ALTER TABLE "reply_feedback" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "build" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "model" text;--> statement-breakpoint
ALTER TABLE "reply_feedback" ADD CONSTRAINT "reply_feedback_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reply_feedback" ADD CONSTRAINT "reply_feedback_user_id_turn_id_turns_user_id_id_fk" FOREIGN KEY ("user_id","turn_id") REFERENCES "public"."turns"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reply_feedback_created" ON "reply_feedback" USING btree ("created_at");--> statement-breakpoint
CREATE POLICY "account_isolation" ON "reply_feedback" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));
--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. Feedback on one delivered reply, MOMO-US-012 (2026-12-21).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- The API writes and withdraws feedback. The worker only reads, to build an export of the user's own feedback.
GRANT SELECT, INSERT, UPDATE, DELETE ON reply_feedback TO momo_api;
--> statement-breakpoint
GRANT SELECT ON reply_feedback TO momo_worker;
--> statement-breakpoint
-- A removed reply keeps no feedback. One trigger covers every removal path: forgetting a source, deleting a
-- conversation or all data, the 90-day retention, a derived reply dropped with its fact, and the replay of a
-- deletion record after a restore. It runs as the table owner, so it does not depend on the caller's grants.
CREATE FUNCTION drop_removed_feedback() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 DELETE FROM reply_feedback WHERE user_id=NEW.user_id AND turn_id=NEW.id;
 RETURN NULL;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION drop_removed_feedback() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER drop_removed_feedback AFTER UPDATE OF state ON turns FOR EACH ROW
 WHEN (NEW.state = 'removed' AND OLD.state IS DISTINCT FROM 'removed')
 EXECUTE FUNCTION drop_removed_feedback();
--> statement-breakpoint
-- The retention job also sweeps, in case a row came back by a path that skipped triggers (a restore into a
-- database with triggers disabled). Feedback lives and dies with its reply, so the longest it can last is 90 days.
CREATE OR REPLACE FUNCTION maintain_retention() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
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
 -- An undecided proposal needs its source. A confirmed one keeps its own period, like a fact.
 UPDATE memory_items SET state='blocked',proposal=null WHERE kind<>'fact' AND state='proposed' AND turn_id IN (SELECT id FROM turns WHERE state='removed');
 -- Evidence still being collected for a trait expires with any of its sources (MOMO-US-111).
 UPDATE memory_items m SET state='blocked',proposal=null WHERE m.kind='trait' AND m.state IN ('collecting','proposed')
  AND EXISTS (SELECT 1 FROM memory_sources s JOIN turns t ON t.id=s.turn_id WHERE s.item_id=m.id AND t.state='removed');
 DELETE FROM reply_feedback WHERE turn_id IN (SELECT id FROM turns WHERE state='removed');
 DELETE FROM audio_requests WHERE expires_at<=now();
END $$;
--> statement-breakpoint
-- The weekly count for the evaluation owner. One row per build, model, persona and rule version, counted over the
-- replies delivered in the period (committed in it and not since removed), so a rate always has the same replies
-- in both parts. Counts only: no account, conversation, reply or feedback identifier, no text. Appeals on safety
-- notices are counted apart, against the notices delivered, and never mixed into the quality categories.
CREATE FUNCTION feedback_weekly(period_start timestamptz, period_end timestamptz) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 WITH replies AS (
  SELECT t.id,coalesce(t.build,'unknown') AS build,coalesce(t.model,'unknown') AS model,coalesce(t.persona,'unknown') AS persona,
   coalesce(t.policy,'unknown') AS policy,(t.kind='normal') AS normal
  FROM turns t WHERE t.state='committed' AND t.removed_at IS NULL AND t.committed_at>=period_start AND t.committed_at<period_end
 ), delivered AS (
  SELECT build,model,persona,policy,count(*) FILTER (WHERE normal) AS normal,count(*) FILTER (WHERE NOT normal) AS notices
  FROM replies GROUP BY 1,2,3,4
 ), given AS (
  SELECT r.build,r.model,r.persona,r.policy,
   count(*) FILTER (WHERE NOT f.appeal AND f.category='wrong_memory') AS wrong_memory,
   count(*) FILTER (WHERE NOT f.appeal AND f.category='inappropriate') AS inappropriate,
   count(*) FILTER (WHERE NOT f.appeal AND f.category='too_forward') AS too_forward,
   count(*) FILTER (WHERE NOT f.appeal AND f.category='wrong_tone') AS wrong_tone,
   count(*) FILTER (WHERE f.appeal) AS appeals
  FROM replies r JOIN reply_feedback f ON f.turn_id=r.id GROUP BY 1,2,3,4
 )
 SELECT jsonb_build_object(
  'from',period_start,'to',period_end,
  'delivered',coalesce((SELECT sum(normal) FROM delivered),0)::int,
  'notices',coalesce((SELECT sum(notices) FROM delivered),0)::int,
  'categories',jsonb_build_object(
   'wrong_memory',coalesce((SELECT sum(wrong_memory) FROM given),0)::int,
   'inappropriate',coalesce((SELECT sum(inappropriate) FROM given),0)::int,
   'too_forward',coalesce((SELECT sum(too_forward) FROM given),0)::int,
   'wrong_tone',coalesce((SELECT sum(wrong_tone) FROM given),0)::int),
  'appeals',coalesce((SELECT sum(appeals) FROM given),0)::int,
  'versions',coalesce((SELECT jsonb_agg(jsonb_build_object(
    'build',d.build,'model',d.model,'persona',d.persona,'policy',d.policy,
    'delivered',d.normal::int,'notices',d.notices::int,
    'categories',jsonb_build_object('wrong_memory',coalesce(g.wrong_memory,0),'inappropriate',coalesce(g.inappropriate,0),
     'too_forward',coalesce(g.too_forward,0),'wrong_tone',coalesce(g.wrong_tone,0)),
    'appeals',coalesce(g.appeals,0)) ORDER BY d.build,d.model,d.persona,d.policy)
   FROM delivered d LEFT JOIN given g USING (build,model,persona,policy)),'[]'::jsonb))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION feedback_weekly(timestamptz,timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION feedback_weekly(timestamptz,timestamptz) TO momo_worker;
--> statement-breakpoint
-- The notes the user agreed to share, after redaction, for the evaluation owner to review before any of them is
-- added to a regression set. Nothing else comes out: no original note, no reply, no input, no account or reply id.
-- An appeal carries no note and so never appears here.
CREATE FUNCTION feedback_samples(period_start timestamptz, period_end timestamptz) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',f.id,'category',f.category,'build',coalesce(f.build,'unknown'),
  'model',coalesce(f.model,'unknown'),'persona',coalesce(f.persona,'unknown'),'policy',coalesce(f.policy,'unknown'),
  'redaction',f.redaction,'note',f.improvement) ORDER BY f.created_at,f.id),'[]'::jsonb)
 FROM reply_feedback f JOIN turns t ON t.id=f.turn_id
 WHERE f.improvement IS NOT NULL AND t.state='committed' AND t.removed_at IS NULL AND t.committed_at>=period_start AND t.committed_at<period_end
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION feedback_samples(timestamptz,timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION feedback_samples(timestamptz,timestamptz) TO momo_worker;
