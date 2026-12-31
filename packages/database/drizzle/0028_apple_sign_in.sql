CREATE TABLE "apple_identities" (
	"user_id" text PRIMARY KEY NOT NULL,
	"subject" text NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "apple_identities_subject" UNIQUE("subject"),
	CONSTRAINT "apple_subject" CHECK (length("apple_identities"."subject") between 1 and 255)
);
--> statement-breakpoint
ALTER TABLE "apple_identities" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "apple_identities" ADD CONSTRAINT "apple_identities_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "account_isolation" ON "apple_identities" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. Sign in with Apple, MOMO-US-615 (2026-12-31).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, DELETE ON apple_identities TO momo_api;
--> statement-breakpoint
-- For the export, which says since when and leaves Apple's number out.
GRANT SELECT (user_id,linked_at) ON apple_identities TO momo_worker;
--> statement-breakpoint
-- Whose Apple account it is, asked before anybody is logged in. It answers one number at a time and lists nothing.
CREATE FUNCTION apple_account(text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT user_id FROM public.apple_identities WHERE apple_identities.subject=$1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION apple_account(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION apple_account(text) TO momo_api;
--> statement-breakpoint
-- Deleting an account takes Apple's number along. A program from before this table does not know of it, and after a
-- rollback one of those runs on this database (MOMO-US-402). Left behind, the number would keep its owner out for good.
CREATE FUNCTION drop_apple_identity() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 DELETE FROM public.apple_identities WHERE user_id=NEW.user_id;
 RETURN NULL;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION drop_apple_identity() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER drop_apple_identity AFTER UPDATE OF deleted_at ON accounts FOR EACH ROW WHEN (NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION drop_apple_identity();
--> statement-breakpoint
-- The console says who signs in with Apple: there is no password to reset for them.
CREATE OR REPLACE FUNCTION admin.accounts(token text,search text,skip integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); wanted text:=lower(btrim(coalesce(search,'')));
BEGIN
 RETURN (WITH found AS (
  SELECT a.user_id,a.created_at,a.last_input,a.disabled_at,a.deleted_at,a.minor_at,a.suspended_at FROM public.accounts a
   WHERE starts_with(a.user_id,'local:') AND strpos(substr(a.user_id,7),wanted)>0
 ) SELECT jsonb_build_object('total',(SELECT count(*) FROM found),'accounts',coalesce((SELECT jsonb_agg(jsonb_build_object(
   'account',substr(f.user_id,7),'created_at',f.created_at,'last_input',f.last_input,'disabled',f.disabled_at IS NOT NULL,'minor',f.minor_at IS NOT NULL,'suspended',f.suspended_at IS NOT NULL,
   'apple',EXISTS(SELECT 1 FROM public.apple_identities i WHERE i.user_id=f.user_id),
   'deleted',f.deleted_at IS NOT NULL,'agreed',admin.agreed(f.user_id),
   'logins',(SELECT count(*) FROM public.login_sessions s WHERE s.user_id=f.user_id AND s.expires>clock_timestamp())
   ) ORDER BY f.created_at DESC NULLS LAST,f.user_id)
  FROM (SELECT * FROM found ORDER BY created_at DESC NULLS LAST,user_id OFFSET greatest(coalesce(skip,0),0) LIMIT 50) f),'[]'::jsonb)));
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION admin.reset_password(token text,account text,new_salt text,new_key text,why text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'admin'); reason text:=admin.because(why); a public.accounts:=admin.lock_account(account);
BEGIN
 IF NOT admin.switch_on('debug') THEN PERFORM admin.refuse(403,'the debug switch is off'); END IF;
 IF NOT admin.agreed(a.user_id) THEN PERFORM admin.refuse(409,'the account has not agreed to the notice'); END IF;
 IF NOT admin.valid_salt(new_salt) OR NOT admin.valid_key(new_key) THEN PERFORM admin.refuse(400,'not a derived key'); END IF;
 UPDATE public.local_credentials SET salt=new_salt,verifier=new_key,version=version+1,temporary='issued' WHERE user_id=a.user_id;
 IF NOT FOUND THEN PERFORM admin.refuse(409,'no_password'); END IF;
 DELETE FROM public.login_sessions WHERE user_id=a.user_id;
 PERFORM admin.note(who,'password_reset',a.user_id,reason,null);
END $$;
