-- Phase 3: read-only big-screen link.
BEGIN;

-- AlterTable
ALTER TABLE "auctions" ADD COLUMN     "display_token" VARCHAR(64);

-- CreateIndex
CREATE UNIQUE INDEX "auctions_display_token_key" ON "auctions"("display_token");

COMMIT;
