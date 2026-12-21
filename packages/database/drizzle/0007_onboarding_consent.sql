ALTER TABLE "accounts" ADD COLUMN "onboarding" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "onboarding_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "memory_hint_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "valid_onboarding" CHECK ("accounts"."onboarding" is null or "accounts"."onboarding" in ('chosen','skipped','existing'));--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. First-run consent explanation, MOMO-US-112 (2026-12-21).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- An account that exists now already had every switch to itself. It is not shown the first-run explanation,
-- and gets no reminder. The migration changes no switch.
UPDATE accounts SET onboarding='existing',onboarding_at=now() WHERE onboarding IS NULL;
