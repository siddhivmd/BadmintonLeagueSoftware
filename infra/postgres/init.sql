-- Runs once when the local Postgres volume is first created.
-- app_user is the runtime role: not a superuser and not a table owner, so Row-Level Security applies to it.
-- Migrations run as "postgres" (owner). Dev-only password.
CREATE ROLE app_user LOGIN PASSWORD 'app_user_dev_password';
CREATE DATABASE shuttlex_test;
GRANT ALL ON DATABASE shuttlex TO app_user;
GRANT ALL ON DATABASE shuttlex_test TO app_user;
