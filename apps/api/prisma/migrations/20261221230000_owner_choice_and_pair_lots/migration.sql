-- Owners-choose auction mode (turn rotation) and pair lots (two players sold together).
BEGIN;
-- CreateEnum
CREATE TYPE "AuctionMode" AS ENUM ('CLASSIC', 'OWNERS_CHOOSE');

-- CreateEnum
CREATE TYPE "LotPick" AS ENUM ('ELITE', 'NORMAL', 'PAIR');

-- AlterTable
ALTER TABLE "auctions" ADD COLUMN     "mode" "AuctionMode" NOT NULL DEFAULT 'CLASSIC',
ADD COLUMN     "turn_index" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "lots" ADD COLUMN     "pick" "LotPick",
ADD COLUMN     "picked_by_owner_id" UUID,
ADD COLUMN     "second_player_id" UUID;

-- AddForeignKey
ALTER TABLE "lots" ADD CONSTRAINT "lots_second_player_id_fkey" FOREIGN KEY ("second_player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lots" ADD CONSTRAINT "lots_picked_by_owner_id_fkey" FOREIGN KEY ("picked_by_owner_id") REFERENCES "owners"("id") ON DELETE SET NULL ON UPDATE CASCADE;


CREATE INDEX "lots_second_player_id_idx" ON "lots"("second_player_id");
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_turn_index_nonneg" CHECK ("turn_index" >= 0);
-- A pair lot has exactly two different players; other lots have one.
ALTER TABLE "lots" ADD CONSTRAINT "lots_pair_consistent" CHECK (
  ("second_player_id" IS NULL AND ("pick" IS NULL OR "pick" <> 'PAIR'))
  OR ("second_player_id" IS NOT NULL AND "pick" = 'PAIR' AND "second_player_id" <> "player_id")
);

COMMIT;
