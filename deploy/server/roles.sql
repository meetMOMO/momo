-- Run by momo.sh on every deployment, so that the passwords in .env are the ones in force. Each program has its own role.
\getenv migrate MOMO_DB_MIGRATE_PASSWORD
\getenv api MOMO_DB_API_PASSWORD
\getenv worker MOMO_DB_WORKER_PASSWORD
SELECT format('CREATE ROLE %I LOGIN', name)
  FROM unnest(ARRAY['momo_migrate', 'momo_api', 'momo_worker']) AS name
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = name) \gexec
ALTER ROLE momo_migrate PASSWORD :'migrate';
ALTER ROLE momo_api PASSWORD :'api';
ALTER ROLE momo_worker PASSWORD :'worker';
GRANT CREATE ON DATABASE momo TO momo_migrate;
GRANT CREATE ON SCHEMA public TO momo_migrate;
REVOKE TEMPORARY ON DATABASE momo FROM PUBLIC;
