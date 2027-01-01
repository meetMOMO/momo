-- Momo asks once how a confirmed plan went, MOMO-US-308 (2027-01-01). A program from before this still runs on the database
-- after a rollback (MOMO-US-402): it writes none of the new columns.
--
-- Messages are written all the time. If the tables are not free within two seconds, nothing changes and the deployment
-- can be run again.
SET LOCAL lock_timeout='2s';
--> statement-breakpoint
ALTER TABLE "greetings" DROP CONSTRAINT "greetings_user_id_source_no_unique";--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "greeting_quieted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "greetings" ADD COLUMN "trigger" text DEFAULT 'silence' NOT NULL;--> statement-breakpoint
ALTER TABLE "greetings" ADD COLUMN "item_id" uuid;--> statement-breakpoint
ALTER TABLE "greetings" ADD COLUMN "item_revision" integer;--> statement-breakpoint
ALTER TABLE "greetings" ADD COLUMN "template" text;--> statement-breakpoint
ALTER TABLE "greetings" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "greetings" ADD COLUMN "result" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "greeting_id" uuid;--> statement-breakpoint
ALTER TABLE "greetings" ADD CONSTRAINT "greetings_item_id_memory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."memory_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_greeting_id_greetings_id_fk" FOREIGN KEY ("greeting_id") REFERENCES "public"."greetings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "greeting_silence" ON "greetings" USING btree ("user_id","source_no") WHERE "greetings"."trigger" = 'silence';--> statement-breakpoint
CREATE UNIQUE INDEX "greeting_plan" ON "greetings" USING btree ("user_id","item_id");--> statement-breakpoint
CREATE INDEX "greeting_item" ON "greetings" USING btree ("item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "turn_answers" ON "turns" USING btree ("greeting_id");--> statement-breakpoint
ALTER TABLE "greetings" ADD CONSTRAINT "valid_trigger" CHECK ("greetings"."trigger" in ('silence','event'));--> statement-breakpoint
ALTER TABLE "greetings" ADD CONSTRAINT "valid_template" CHECK ("greetings"."template" in ('smooth','after'));--> statement-breakpoint
ALTER TABLE "greetings" ADD CONSTRAINT "valid_result" CHECK ("greetings"."result" in ('late','consent','memory','stopped','paused','quota','unanswered','told','another','budget','review','fault','changed','answered','dismissed','ignored','withdrawn'));--> statement-breakpoint
ALTER TABLE "greetings" ADD CONSTRAINT "no_words" CHECK ("greetings"."trigger" = 'silence' or "greetings"."body" is null);
--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below.
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- The switch means something else now, so nobody has agreed to it yet (D-49). Whoever wants it turns it on again.
UPDATE accounts SET greeting=false,greeting_version=greeting_version+1,greeting_start=null WHERE greeting;
--> statement-breakpoint
-- Who may have something to be asked about, or a question to be put away. Only identifiers leave, and every condition is
-- checked again under the account's own lock. The days are wide enough for every time zone: a zone that PostgreSQL does not
-- know would fail the query for everybody, so the exact hour is worked out in the program.
CREATE FUNCTION opening_users(moment timestamptz) RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT a.user_id FROM accounts a WHERE a.greeting AND a.deleted_at IS NULL AND a.disabled_at IS NULL
  AND (EXISTS(SELECT 1 FROM memory_items m WHERE m.user_id=a.user_id AND m.kind='event' AND m.state='confirmed'
    AND m.proposal->>'date' BETWEEN to_char((moment AT TIME ZONE 'UTC')-interval '2 days','YYYY-MM-DD') AND to_char(moment AT TIME ZONE 'UTC','YYYY-MM-DD')
    AND NOT EXISTS(SELECT 1 FROM greetings g WHERE g.user_id=m.user_id AND g.item_id=m.id))
   OR EXISTS(SELECT 1 FROM greetings g WHERE g.user_id=a.user_id AND g.trigger='event' AND g.sent_at IS NOT NULL
    AND g.hidden_at IS NULL AND g.expires_at<=moment))
  ORDER BY a.user_id
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION opening_users(timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION opening_users(timestamptz) TO momo_api;
