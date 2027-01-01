-- What the page promises about somebody's data holds, MOMO-US-103 and 404 (2027-01-01).

-- ── The export, MOMO-US-103 ──
-- The worker writes the file. It may read what the user wrote in the settings of their Momo and what they call their
-- logins, and nothing else of either.
GRANT SELECT (user_id,agent_profile) ON relations TO momo_worker;
--> statement-breakpoint
GRANT SELECT (user_id,client,name,created_at,last_used,expires) ON login_sessions TO momo_worker;
