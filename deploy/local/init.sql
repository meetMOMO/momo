-- Local container only. The database is not published to the host.
CREATE ROLE ember_migrate LOGIN PASSWORD 'local-migrate';
CREATE ROLE ember_api LOGIN PASSWORD 'local-api';
CREATE ROLE ember_worker LOGIN PASSWORD 'local-worker';
GRANT CREATE ON DATABASE ember TO ember_migrate;
GRANT CREATE ON SCHEMA public TO ember_migrate;
REVOKE TEMPORARY ON DATABASE ember FROM PUBLIC;
