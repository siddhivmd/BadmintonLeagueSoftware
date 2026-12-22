-- Optional public playing details shown on the live screens (club, age, rank, last season...).
BEGIN;
ALTER TABLE "players" ADD COLUMN "profile" JSONB;
COMMIT;
