-- Nobody can keep others out of the console or hold up a cry for help, MOMO-US-501, 504 and 001 (2027-01-02). Functions, and
-- where a wrong login came from. A program from before this still runs on the database after a rollback (MOMO-US-402): it
-- names no source, and then all of its tries count as from one, as they did.

-- ── Wrong logins count by where they come from, MOMO-US-501 ──
-- So that somebody else's wrong tries do not count against the operator. The chat counts the same way (MOMO-US-404).
ALTER TABLE admin.guesses ADD COLUMN source text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE admin.guesses DROP CONSTRAINT guesses_pkey, ADD PRIMARY KEY (name,source);
--> statement-breakpoint
DROP FUNCTION admin.login(text,text,text);
--> statement-breakpoint
DROP FUNCTION admin.guessed(text);
--> statement-breakpoint
-- True once a name has had its ten guesses in 15 minutes from one place. It counts first: guesses sent together share the row.
CREATE FUNCTION admin.guessed(who text,source text) RETURNS boolean LANGUAGE sql SET search_path=pg_catalog AS $$
 INSERT INTO admin.guesses AS g(name,source,count,since) VALUES($1,left($2,64),1,clock_timestamp()) ON CONFLICT (name,source) DO UPDATE SET
  count=CASE WHEN g.since<=clock_timestamp()-interval '15 minutes' THEN 1 ELSE least(g.count+1,1000) END,
  since=CASE WHEN g.since<=clock_timestamp()-interval '15 minutes' THEN clock_timestamp() ELSE g.since END
 RETURNING count>10
$$;
--> statement-breakpoint
-- As in 0019. The right password clears the tries from its own place and no others, or a guesser would get new ones
-- whenever the operator logs in.
CREATE FUNCTION admin.login(name text,key text,fresh text,source text DEFAULT '') RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
#variable_conflict use_column
DECLARE typed text:=left(lower(btrim($1)),64); place text:=left(coalesce($4,''),64); who admin.operators;
BEGIN
 DELETE FROM admin.guesses g WHERE g.since<=clock_timestamp()-interval '15 minutes';
 IF admin.guessed(typed,place) THEN RETURN 'limited'; END IF;
 SELECT o.* INTO who FROM admin.operators o WHERE o.name=typed;
 IF who.id IS NULL OR who.disabled_at IS NOT NULL OR who.verifier<>admin.digest(key) THEN
  -- Someone may have typed the password where the name goes, so only a name we know is written down.
  INSERT INTO admin.audit(operator_id,operator_name,action) VALUES(who.id,coalesce(who.name,'未知账号'),'login_failed');
  RETURN 'wrong';
 END IF;
 IF length(coalesce(fresh,''))<32 THEN PERFORM admin.refuse(400,'the token is too short'); END IF;
 DELETE FROM admin.guesses g WHERE g.name=typed AND g.source=place;
 DELETE FROM admin.sessions s WHERE s.expires_at<=clock_timestamp();
 INSERT INTO admin.sessions(digest,operator_id,expires_at) VALUES(admin.digest(fresh),who.id,clock_timestamp()+interval '12 hours');
 PERFORM admin.note(who,'login',null,null,null);
 RETURN 'ok';
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION admin.guessed(text,text),admin.login(text,text,text,text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION admin.login(text,text,text,text) TO momo_console;
--> statement-breakpoint
-- As in 0026, with a count of its own: only somebody who is logged in gets here, so nobody else can use it up, and a stolen
-- login cannot go on from one address after another.
CREATE OR REPLACE FUNCTION admin.change_password(token text,current_key text,new_salt text,new_key text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'any');
BEGIN
 IF NOT admin.valid_salt(new_salt) OR NOT admin.valid_key(new_key) THEN PERFORM admin.refuse(400,'not a derived key'); END IF;
 IF admin.guessed(who.name,'password') THEN RETURN 'limited'; END IF;
 IF who.verifier<>admin.digest(current_key) THEN RETURN 'wrong'; END IF;
 UPDATE admin.operators o SET salt=new_salt,verifier=admin.digest(new_key) WHERE o.id=who.id AND o.verifier=who.verifier;
 IF NOT FOUND THEN PERFORM admin.refuse(409,'changed meanwhile'); END IF;
 DELETE FROM admin.sessions s WHERE s.operator_id=who.id AND s.digest<>admin.digest(token);
 DELETE FROM admin.guesses g WHERE g.name=who.name AND g.source='password';
 PERFORM admin.note(who,'password',null,null,null);
 RETURN 'ok';
END $$;
--> statement-breakpoint

-- ── The contact of a closed case, MOMO-US-504 ──
-- As in 0019, but not for good. Whoever once took a case could look the contact up years later, also one that the user
-- named since. It ends when the case leaves the list, 30 days after it was closed (0039).
CREATE OR REPLACE FUNCTION admin.open_case(token text,item uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who admin.operators:=admin.enter(token,'duty'); account text; old boolean;
BEGIN
 SELECT s.user_id,s.status='reviewed' AND NOT EXISTS(SELECT 1 FROM safety_ops.dispositions d WHERE d.case_id=s.turn_id AND d.reviewed_at>clock_timestamp()-interval '30 days')
  INTO account,old FROM public.safety_cases s JOIN admin.claims c ON c.case_id=s.turn_id AND c.claimed_at IS NOT NULL
  WHERE s.turn_id=item AND (c.operator_id=who.id OR who.role='admin');
 IF NOT FOUND THEN PERFORM admin.refuse(403,'take the case first'); END IF;
 IF old THEN PERFORM admin.refuse(404,'closed long ago'); END IF;
 PERFORM admin.note(who,'contact_view',item::text,null,jsonb_build_object('account',account));
 RETURN admin.start_view(who,'contact',item::text);
END $$;
--> statement-breakpoint

-- ── Who waits for an answer, MOMO-US-001 ──
-- Like ready_turn_users() of 0019, which a program from before this still calls. Whoever may be in danger comes before
-- everybody else, and `urgent` says so: that message needs no free place.
CREATE FUNCTION waiting_turn_users(max_users integer) RETURNS TABLE(user_id text,urgent boolean) LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT t.user_id,bool_or(t.kind = 'crisis') FROM turns t
  JOIN accounts a ON a.user_id = t.user_id AND a.deleted_at IS NULL AND a.disabled_at IS NULL AND a.data_version = t.data_version
  JOIN conversations c ON c.id = t.conversation_id AND c.revoked_at IS NULL
 WHERE channel_available('text')
  AND (t.state = 'queued' OR (t.state = 'processing' AND t.lease_until <= clock_timestamp()))
  AND (t.kind <> 'normal' OR NOT EXISTS (SELECT 1 FROM turns p WHERE p.conversation_id = t.conversation_id
   AND p.source_no < t.source_no AND p.kind = 'normal' AND p.state IN ('queued','processing','paused')))
 GROUP BY t.user_id
 ORDER BY bool_or(t.kind = 'crisis') DESC, min(t.received_at), t.user_id
 LIMIT greatest(least(max_users, 200), 0)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION waiting_turn_users(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION waiting_turn_users(integer) TO momo_api;
