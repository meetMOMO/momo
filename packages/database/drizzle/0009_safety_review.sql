-- No account, body, contact details or free-form notes are copied to the operator register.
CREATE SCHEMA safety_ops;
--> statement-breakpoint
CREATE TABLE safety_ops.dispositions (
 case_id uuid PRIMARY KEY REFERENCES safety_cases(turn_id),
 previous_status text NOT NULL,
 procedure_version text NOT NULL,
 reviewer uuid NOT NULL,
 disposition text NOT NULL CHECK (disposition IN ('handoff_confirmed','reviewed_no_contact','false_positive')),
 evidence_id uuid NOT NULL UNIQUE,
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
--> statement-breakpoint
-- Reports include acknowledged referrals that have not been reviewed yet. A receipt is not a resolution.
CREATE VIEW safety_ops.open_cases AS
 SELECT turn_id AS case_id,protocol,region,status,created_at,
  status='needs_review' OR (status='pending' AND created_at < now()-interval '1 minute') AS failed_delivery
 FROM public.safety_cases WHERE status IN ('pending','needs_review','received');
--> statement-breakpoint
CREATE FUNCTION safety_ops.record_disposition(target uuid,expected_protocol text,operator_id uuid,decision text,evidence uuid)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE item public.safety_cases%ROWTYPE;
BEGIN
 SELECT * INTO item FROM public.safety_cases WHERE turn_id=target FOR UPDATE;
 IF NOT FOUND OR item.protocol IS DISTINCT FROM expected_protocol OR
   NOT (item.status IN ('needs_review','received') OR (item.status='pending' AND item.created_at<clock_timestamp()-interval '1 minute'))
   THEN RETURN false; END IF;
 INSERT INTO safety_ops.dispositions(case_id,previous_status,procedure_version,reviewer,disposition,evidence_id)
 VALUES (target,item.status,item.protocol,operator_id,decision,evidence) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.safety_cases SET status='reviewed' WHERE turn_id=target;
 RETURN true;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION safety_ops.record_disposition(uuid,text,uuid,text,uuid) FROM PUBLIC;
--> statement-breakpoint
-- Runtime roles may only create a pending case and record its first receiver acknowledgement.
CREATE FUNCTION safety_ops.guard_case() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF current_user IN ('ember_api','ember_worker') THEN
  IF (TG_OP='INSERT' AND NEW.status<>'pending') OR
     (TG_OP='UPDATE' AND (OLD.status<>'pending' OR NEW.status NOT IN ('needs_review','received') OR
       (to_jsonb(OLD)-'status') IS DISTINCT FROM (to_jsonb(NEW)-'status'))) THEN
    RAISE EXCEPTION 'invalid case transition';
  END IF;
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_case BEFORE INSERT OR UPDATE ON safety_cases FOR EACH ROW EXECUTE FUNCTION safety_ops.guard_case();
