ALTER TABLE "devices" ADD COLUMN "display" text;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "valid_display" CHECK ("devices"."display" ~ '^[0-9a-f]{16}$');--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. The round display over Bluetooth, MOMO-US-627 (2026-12-31).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
GRANT UPDATE (display) ON devices TO momo_api;
--> statement-breakpoint
-- Whoever holds a round display may link it to another account, like after a factory reset. This ends the login it had,
-- whoever that belongs to, and the device goes with it. `proof` is the login whose token the display itself has: its
-- addresses alone are no secret, so without it only a link that was never used gives way. True when the device is free.
CREATE FUNCTION free_device(digest text,proof uuid) RETURNS boolean
 LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 WITH gone AS (DELETE FROM login_sessions s USING devices d WHERE d.id=s.id AND d.hardware=digest
  AND (d.confirmed_at IS NULL OR d.id=proof) RETURNING s.id)
 SELECT NOT EXISTS(SELECT 1 FROM devices d WHERE d.hardware=digest AND d.id NOT IN (SELECT id FROM gone))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION free_device(text,uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION free_device(text,uuid) TO momo_api;
