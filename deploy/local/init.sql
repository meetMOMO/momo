-- Local container only. The database is not published to the host.
CREATE ROLE momo_migrate LOGIN PASSWORD 'local-migrate';
CREATE ROLE momo_api LOGIN PASSWORD 'local-api';
CREATE ROLE momo_worker LOGIN PASSWORD 'local-worker';
GRANT CREATE ON DATABASE momo TO momo_migrate;
GRANT CREATE ON SCHEMA public TO momo_migrate;
REVOKE TEMPORARY ON DATABASE momo FROM PUBLIC;
