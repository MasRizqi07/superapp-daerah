#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username postgres --dbname pasarloka <<'SQL'
DO $$
BEGIN
  EXECUTE format('CREATE ROLE pilot LOGIN PASSWORD %L', trim(pg_read_file('/run/secrets/db_password')));
END $$;
ALTER DATABASE pasarloka OWNER TO pilot;
SQL
