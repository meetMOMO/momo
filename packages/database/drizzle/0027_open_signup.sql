ALTER TABLE "registrations" DROP CONSTRAINT "registration_origin";--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "tester" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registration_origin" CHECK ("registrations"."origin" in ('invited','command','open'));--> statement-breakpoint
-- Up to 2026-12-27 only people who test Momo had signed up anywhere, so none of them keeps a region from trying another
-- model (D-41). Whoever comes later counts.
-- An account without a creation date is older than 0019.
UPDATE "registrations" r SET "tester"=true FROM "accounts" a
 WHERE a.user_id=r.user_id AND r.origin<>'command' AND coalesce(a.created_at,'-infinity')<'2026-12-28 00:00+08';
--> statement-breakpoint
-- Somebody real signed up in this region, with an invitation or by themselves. An account whose region is not set up
-- here belongs to the server's own.
CREATE OR REPLACE FUNCTION admin.real_people(code text) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.registrations r JOIN public.accounts a ON a.user_id=r.user_id
  WHERE r.origin<>'command' AND NOT r.tester AND a.deleted_at IS NULL AND (a.region=code
   OR (a.region='unknown' AND code=admin.reported()->>'region')))
$$;
--> statement-breakpoint
-- The console says who can sign up: whoever has an invitation, or anyone (D-41).
CREATE OR REPLACE FUNCTION admin.me(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'any');
BEGIN
 RETURN jsonb_build_object('name',who.name,'role',who.role,'debug',admin.switch_on('debug'),'registration',admin.switch_on('registration'),
  'anyone',coalesce(admin.reported()->>'signup'='open',false));
END $$;
