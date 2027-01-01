-- What the person on duty sees of the crisis cases, the appeals and the accounts, MOMO-US-504 to 506 (2027-01-01). Only
-- functions. Each keeps its name and its rights, and an answer only gains fields, so a program from before this still runs
-- on the database after a rollback (MOMO-US-402).

-- ── How many cases wait for somebody, MOMO-US-506 ──
-- As before, except for the cases. Only those the group was not told about counted, so the status page said that nothing
-- waits while nobody had taken a case. And one that somebody had taken counted until it was closed. A notice that arrived
-- says nothing about who read it: now every open case counts that is a minute old and that nobody has taken.
CREATE OR REPLACE FUNCTION queue_health() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,public AS $$
 SELECT jsonb_build_object(
 'waiting',count(*) filter(where state in ('queued','processing') and operation<>'backup'),
 'oldest',coalesce(max(extract(epoch from (now()-received_at))) filter(where state in ('queued','processing') and operation<>'backup'),0),
 'failed',count(*) filter(where state='failed'),
 'external',count(*) filter(where operation='external' and state<>'done' and attempts>0),
 'online',count(*) filter(where operation='online' and state<>'done' and received_at<now()-interval '24 hours'),
 'corrections',(select count(*) from memory_items where kind='fact' and ((state='pending' and created_at<now()-interval '24 hours') or (state='blocked' and value is not null))),
 'unknown',(select count(*) from call_attempts where outcome in ('started','unknown') and receipt is null and reserved_at<now()-interval '30 seconds'
   and reserved_at>coalesce((select m.at from admin.marks m where m.name='unknown'),'-infinity')),
 'escalations',(select count(*) from safety_cases s where s.status<>'reviewed' and s.created_at<now()-interval '1 minute'
   and not exists(select 1 from admin.claims c where c.case_id=s.turn_id and c.claimed_at is not null)))
 FROM outbox WHERE state<>'done'
$$;
