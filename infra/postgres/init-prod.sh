#!/bin/sh
# Runs once when the production Postgres volume is first created.
# app_user is the API's runtime role: not a superuser, not a table owner, so Row-Level Security
# applies. It may only connect; migrations grant it table access.
set -eu
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD must be set}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v pw="$APP_DB_PASSWORD" -v dbname="$POSTGRES_DB" <<'SQL'
CREATE ROLE app_user LOGIN PASSWORD :'pw';
GRANT CONNECT ON DATABASE :"dbname" TO app_user;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SQL
