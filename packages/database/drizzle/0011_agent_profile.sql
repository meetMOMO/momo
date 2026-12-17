ALTER TABLE "relations" ADD COLUMN "agent_profile" jsonb;--> statement-breakpoint
ALTER TABLE "relations" ADD COLUMN "agent_version" integer DEFAULT 0 NOT NULL;