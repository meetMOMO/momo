CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"hardware" text NOT NULL,
	"board" text,
	"firmware" text,
	"bound_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone,
	"heard_by" text NOT NULL,
	"remember" boolean DEFAULT false NOT NULL,
	"recall" boolean DEFAULT false NOT NULL,
	"introduced_at" timestamp with time zone,
	CONSTRAINT "devices_hardware_unique" UNIQUE("hardware")
);
--> statement-breakpoint
ALTER TABLE "devices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "login_id" uuid;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "client" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "client_name" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "recall" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "remember" text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_id_login_sessions_id_fk" FOREIGN KEY ("id") REFERENCES "public"."login_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "valid_remember" CHECK ("turns"."remember" in ('auto','ask','no'));--> statement-breakpoint
CREATE POLICY "account_isolation" ON "devices" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));
--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. Xiaozhi devices, MOMO-US-603, 621 and 624 (2026-12-24).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT ON devices TO momo_api;
--> statement-breakpoint
GRANT UPDATE (board,firmware,confirmed_at,heard_by,remember,recall,introduced_at) ON devices TO momo_api;
--> statement-breakpoint
-- A device that asks for its settings names itself, not an account. This tells the API whose it is and nothing else.
CREATE FUNCTION bound_device(digest text) RETURNS TABLE(id uuid,user_id text,confirmed boolean,age_seconds double precision)
 LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT d.id,d.user_id,d.confirmed_at IS NOT NULL,extract(epoch FROM clock_timestamp()-d.bound_at)::float8
  FROM devices d JOIN accounts a ON a.user_id=d.user_id AND a.deleted_at IS NULL WHERE d.hardware=digest
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION bound_device(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION bound_device(text) TO momo_api;
--> statement-breakpoint
-- A device that never used its token within the time it could still fetch it has to be bound again, maybe by someone
-- else. A device that did use it is never released this way.
CREATE FUNCTION release_device(digest text,after_seconds integer) RETURNS boolean
 LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 WITH gone AS (DELETE FROM login_sessions s USING devices d WHERE d.id=s.id AND d.hardware=digest AND d.confirmed_at IS NULL
  AND d.bound_at<clock_timestamp()-make_interval(secs=>greatest(after_seconds,60)) RETURNING 1)
 SELECT EXISTS(SELECT 1 FROM gone)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION release_device(text,integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION release_device(text,integer) TO momo_api;
