-- Elite wheel: Elite players are drawn to teams at random instead of being auctioned.
-- Grades set the bidding order of the main round (A+, then A, then B).
BEGIN;
CREATE TYPE "PlayerGrade" AS ENUM ('A_PLUS', 'A', 'B');
ALTER TABLE "auctions" ADD COLUMN "elite_wheel" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "players" ADD COLUMN "grade" "PlayerGrade";
ALTER TABLE "players" ADD COLUMN "own_team_id" UUID;
ALTER TABLE "lots" ADD COLUMN "wheel_owner_ids" JSONB;
CREATE INDEX "players_own_team_id_idx" ON "players"("own_team_id");
ALTER TABLE "players" ADD CONSTRAINT "players_own_team_id_fkey" FOREIGN KEY ("own_team_id") REFERENCES "owners"("id") ON DELETE SET NULL ON UPDATE CASCADE;
COMMIT;
