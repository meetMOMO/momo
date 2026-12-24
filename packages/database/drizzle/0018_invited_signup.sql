CREATE TABLE "registrations" (
	"user_id" text PRIMARY KEY NOT NULL,
	"origin" text NOT NULL,
	"invitation_id" uuid,
	"birth_year" integer,
	"contact_name" text,
	"contact_phone" text,
	"notice_version" text NOT NULL,
	"agreed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "registration_origin" CHECK ("registrations"."origin" in ('invited','command')),
	CONSTRAINT "registration_complete" CHECK ("registrations"."origin" <> 'invited' or ("registrations"."invitation_id" is not null and "registrations"."birth_year" is not null and "registrations"."contact_name" is not null and "registrations"."contact_phone" is not null))
);
--> statement-breakpoint
ALTER TABLE "registrations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_user_id_accounts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "account_isolation" ON "registrations" AS PERMISSIVE FOR ALL TO "momo_api", "momo_worker" USING (user_id = nullif(current_setting('momo.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('momo.user_id', true), ''));--> statement-breakpoint
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Maintained by hand below. Invited signup, the two master switches and the audit log, MOMO-US-404 (2026-12-24).
-- ─────────────────────────────────────────────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, DELETE ON registrations TO momo_api;
--> statement-breakpoint
GRANT UPDATE (notice_version,agreed_at) ON registrations TO momo_api;
--> statement-breakpoint
GRANT SELECT ON registrations TO momo_worker;
--> statement-breakpoint
-- Everything only the operators and the console may touch. The API and the worker cannot even look inside.
CREATE SCHEMA admin;
--> statement-breakpoint
REVOKE ALL ON SCHEMA admin FROM PUBLIC;
--> statement-breakpoint
-- Every action of an operator or a server command, written in the same transaction as the action. Never changed.
-- `target` is an account, a case or another id. No message, password, code or contact goes in here.
CREATE TABLE admin.audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 at timestamptz NOT NULL DEFAULT clock_timestamp(),
 operator_id uuid,operator_name text NOT NULL,
 action text NOT NULL,target text,reason text,
 detail jsonb NOT NULL DEFAULT '{}'::jsonb
);
--> statement-breakpoint
CREATE INDEX audit_time ON admin.audit (at DESC,id);
--> statement-breakpoint
CREATE FUNCTION admin.keep_audit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'the audit log only grows'; END $$;
--> statement-breakpoint
CREATE TRIGGER keep_audit BEFORE UPDATE OR DELETE ON admin.audit FOR EACH ROW EXECUTE FUNCTION admin.keep_audit();
--> statement-breakpoint
CREATE TRIGGER keep_audit_table BEFORE TRUNCATE ON admin.audit FOR EACH STATEMENT EXECUTE FUNCTION admin.keep_audit();
--> statement-breakpoint
-- Both off until a server command turns them on. Nothing the console may call changes them.
CREATE TABLE admin.switches (
 name text PRIMARY KEY CHECK(name IN ('registration','debug')),
 enabled boolean NOT NULL DEFAULT false,changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
--> statement-breakpoint
INSERT INTO admin.switches(name) VALUES('registration'),('debug');
--> statement-breakpoint
CREATE FUNCTION admin.set_switch(target text,wanted boolean) RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE before boolean;
BEGIN
 SELECT enabled INTO before FROM admin.switches WHERE name=target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown switch'; END IF;
 UPDATE admin.switches SET enabled=wanted,changed_at=clock_timestamp() WHERE name=target;
 INSERT INTO admin.audit(operator_name,action,target,detail)
  VALUES('服务器命令','switch',target,jsonb_build_object('from',before,'to',wanted));
 RETURN wanted;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.switch_on(target text) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce((SELECT enabled FROM admin.switches WHERE name=target),false)
$$;
--> statement-breakpoint
-- An invitation is kept as a digest. The code is shown once, to whoever issues it.
CREATE TABLE admin.invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 digest text NOT NULL UNIQUE,
 issuer_id uuid,issuer text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL,
 uses integer NOT NULL CHECK(uses BETWEEN 1 AND 100),
 used integer NOT NULL DEFAULT 0,
 revoked_at timestamptz,
 CHECK(used BETWEEN 0 AND uses)
);
--> statement-breakpoint
-- How a code is typed does not matter: case, spaces, hyphens, and the letters that look like 0 and 1.
CREATE FUNCTION admin.invitation_digest(code text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(translate(regexp_replace(upper(code),'[^0-9A-Z]','','g'),'OIL','011'),'UTF8')),'hex')
$$;
--> statement-breakpoint
CREATE FUNCTION admin.issue_invitation(operator uuid,operator_name text,allowed integer,days integer)
RETURNS TABLE(id uuid,code text,expires_at timestamptz) LANGUAGE plpgsql SET search_path=pg_catalog AS $$
#variable_conflict use_column
DECLARE noise bytea; plain text:=''; fresh uuid; until timestamptz;
BEGIN
 IF allowed IS NULL OR allowed NOT BETWEEN 1 AND 100 OR days IS NULL OR days NOT BETWEEN 1 AND 90 THEN
  RAISE EXCEPTION 'an invitation is for 1 to 100 people and 1 to 90 days' USING ERRCODE='22023'; END IF;
 -- 244 random bits, evened out by the hash. 16 characters keep 80 of them.
 noise:=sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text,'UTF8'));
 FOR i IN 0..15 LOOP
  plain:=plain||CASE WHEN i>0 AND i%4=0 THEN '-' ELSE '' END||substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ',(get_byte(noise,i)&31)+1,1);
 END LOOP;
 INSERT INTO admin.invitations(digest,issuer_id,issuer,uses,expires_at)
  VALUES(admin.invitation_digest(plain),operator,operator_name,allowed,clock_timestamp()+days*interval '1 day')
  RETURNING admin.invitations.id,admin.invitations.expires_at INTO fresh,until;
 INSERT INTO admin.audit(operator_id,operator_name,action,target,detail)
  VALUES(operator,operator_name,'invitation_issue',fresh::text,jsonb_build_object('uses',allowed,'expires',until));
 RETURN QUERY SELECT fresh,plain,until;
END $$;
--> statement-breakpoint
CREATE FUNCTION admin.revoke_invitation(operator uuid,operator_name text,target uuid) RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 UPDATE admin.invitations SET revoked_at=clock_timestamp() WHERE id=target AND revoked_at IS NULL;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO admin.audit(operator_id,operator_name,action,target) VALUES(operator,operator_name,'invitation_revoke',target::text);
 RETURN true;
END $$;
--> statement-breakpoint
-- The only two things the API learns: whether signup is open, and which invitation a code was. The caller creates the
-- account in the same transaction, so a refused name gives the use back.
CREATE FUNCTION signup_open() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT admin.switch_on('registration')
$$;
--> statement-breakpoint
CREATE FUNCTION redeem_invitation(code text) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE admin.invitations SET used=used+1 WHERE digest=admin.invitation_digest(code) AND revoked_at IS NULL
  AND expires_at>clock_timestamp() AND used<uses AND admin.switch_on('registration') RETURNING id
$$;
--> statement-breakpoint
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA admin FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION signup_open(),redeem_invitation(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION signup_open(),redeem_invitation(text) TO momo_api;
--> statement-breakpoint
-- Before a restored database is opened again: nothing handed out earlier still opens a door, and both switches are off.
CREATE FUNCTION admin.after_restore() RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 UPDATE admin.invitations SET revoked_at=clock_timestamp() WHERE revoked_at IS NULL;
 UPDATE admin.switches SET enabled=false,changed_at=clock_timestamp() WHERE enabled;
 INSERT INTO admin.audit(operator_name,action) VALUES('服务器命令','restore');
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION admin.after_restore() FROM PUBLIC;
