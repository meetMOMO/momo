-- Local container only. The database is not published to the host. Runs when the database is made, and again before every
-- migration, so that a database from before a new role gets it too.
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', 'momo_' || name, 'local-' || name)
  FROM unnest(ARRAY['migrate', 'api', 'worker', 'console']) AS name
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'momo_' || name) \gexec
GRANT CREATE ON DATABASE momo TO momo_migrate;
GRANT CREATE ON SCHEMA public TO momo_migrate;
REVOKE TEMPORARY ON DATABASE momo FROM PUBLIC;
