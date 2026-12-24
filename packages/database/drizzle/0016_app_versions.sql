CREATE TABLE "app_versions" (
	"platform" text PRIMARY KEY NOT NULL,
	"minimum" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_platform" CHECK ("app_versions"."platform" in ('ios','android')),
	CONSTRAINT "app_minimum" CHECK ("app_versions"."minimum" ~ '^[0-9]{1,4}(\.[0-9]{1,4}){2}$')
);
--> statement-breakpoint
-- Maintained by hand: the operator writes it as the database owner (momo.sh app), the API only reads it.
GRANT SELECT ON app_versions TO momo_api;
