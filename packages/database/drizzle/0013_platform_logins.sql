ALTER TABLE "login_sessions" ADD COLUMN "client" text DEFAULT 'web' NOT NULL;--> statement-breakpoint
ALTER TABLE "login_sessions" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "login_sessions" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "login_sessions" ADD COLUMN "last_used" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "login_sessions" ADD COLUMN "refresh_no" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "login_sessions" ADD COLUMN "refresh_seen" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "login_sessions" ADD CONSTRAINT "valid_client" CHECK ("login_sessions"."client" in ('web','ios','android','device'));
--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. Logins of phones and devices, MOMO-US-601 (2026-12-24).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- The API may note that a login was used, that its tokens were exchanged and what the user calls it. It still cannot
-- move a login to another account, change what kind it is or bring back one that was removed.
GRANT UPDATE (name,last_used,refresh_no,refresh_seen) ON login_sessions TO momo_api;
