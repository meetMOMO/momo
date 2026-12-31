ALTER TABLE "devices" ADD COLUMN "display" text;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "valid_display" CHECK ("devices"."display" ~ '^[0-9a-f]{16}$');--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. The round display over Bluetooth, MOMO-US-627 (2026-12-31).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
GRANT UPDATE (display) ON devices TO momo_api;
--> statement-breakpoint
-- Whoever holds a round display may link it to another account, like after a factory reset. This ends the login it had,
-- whoever that belongs to, and the device goes with it. The API calls it only for a ticket it gave out itself.
CREATE FUNCTION free_device(digest text) RETURNS boolean
 LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 WITH gone AS (DELETE FROM login_sessions s USING devices d WHERE d.id=s.id AND d.hardware=digest RETURNING 1)
 SELECT EXISTS(SELECT 1 FROM gone)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION free_device(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION free_device(text) TO momo_api;
