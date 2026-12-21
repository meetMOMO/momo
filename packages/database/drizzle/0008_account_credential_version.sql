ALTER TABLE "local_credentials" ADD COLUMN "version" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. Password change, MOMO-US-014 (2026-12-21).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Only the three credential columns can be rewritten, and only by the API role under the owner policy.
-- Existing accounts keep version 0. The migration changes no verifier and no session.
GRANT UPDATE (salt, verifier, version) ON local_credentials TO momo_api;
