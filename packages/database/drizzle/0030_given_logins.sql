ALTER TABLE "login_sessions" ADD COLUMN "given_by" uuid;--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. A phone lets the user's watch in, MOMO-US-609 (2026-12-31).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
GRANT UPDATE (given_by) ON login_sessions TO momo_api;
