-- Phase 2: live auction engine (lots, bids) and the purse ledger.
BEGIN;

-- CreateEnum
CREATE TYPE "LotResult" AS ENUM ('OPEN', 'SOLD', 'UNSOLD', 'CANCELLED', 'UNDONE');

-- CreateEnum
CREATE TYPE "PurseTxType" AS ENUM ('OPENING', 'PURCHASE', 'REFUND', 'ADJUSTMENT');

-- AlterTable
ALTER TABLE "auctions" ADD COLUMN     "completed_at" TIMESTAMPTZ(3),
ADD COLUMN     "current_lot_id" UUID,
ADD COLUMN     "live_version" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "paused_remaining_ms" INTEGER,
ADD COLUMN     "started_at" TIMESTAMPTZ(3),
ADD COLUMN     "timer_ends_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "owners" ADD COLUMN     "balance" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "players" ADD COLUMN     "sold_at" TIMESTAMPTZ(3),
ADD COLUMN     "sold_price" INTEGER,
ADD COLUMN     "sold_to_owner_id" UUID;

-- CreateTable
CREATE TABLE "lots" (
    "id" UUID NOT NULL,
    "auction_id" UUID NOT NULL,
    "player_id" UUID NOT NULL,
    "stage" "AuctionStage" NOT NULL,
    "base_price" INTEGER NOT NULL,
    "current_bid" INTEGER,
    "leader_owner_id" UUID,
    "result" "LotResult" NOT NULL DEFAULT 'OPEN',
    "winner_owner_id" UUID,
    "final_price" INTEGER,
    "opened_by_id" UUID,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(3),

    CONSTRAINT "lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bids" (
    "id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "placed_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bids_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purse_transactions" (
    "id" UUID NOT NULL,
    "auction_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "type" "PurseTxType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "player_id" UUID,
    "lot_id" UUID,
    "reason" VARCHAR(300),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purse_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lots_auction_id_opened_at_idx" ON "lots"("auction_id", "opened_at");

-- CreateIndex
CREATE INDEX "lots_player_id_idx" ON "lots"("player_id");

-- CreateIndex
CREATE INDEX "bids_owner_id_idx" ON "bids"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "bids_lot_id_amount_key" ON "bids"("lot_id", "amount");

-- CreateIndex
CREATE INDEX "purse_transactions_auction_id_owner_id_created_at_idx" ON "purse_transactions"("auction_id", "owner_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "auctions_current_lot_id_key" ON "auctions"("current_lot_id");

-- CreateIndex
CREATE INDEX "players_sold_to_owner_id_idx" ON "players"("sold_to_owner_id");

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_current_lot_id_fkey" FOREIGN KEY ("current_lot_id") REFERENCES "lots"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "players" ADD CONSTRAINT "players_sold_to_owner_id_fkey" FOREIGN KEY ("sold_to_owner_id") REFERENCES "owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lots" ADD CONSTRAINT "lots_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lots" ADD CONSTRAINT "lots_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lots" ADD CONSTRAINT "lots_leader_owner_id_fkey" FOREIGN KEY ("leader_owner_id") REFERENCES "owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lots" ADD CONSTRAINT "lots_winner_owner_id_fkey" FOREIGN KEY ("winner_owner_id") REFERENCES "owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids" ADD CONSTRAINT "bids_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "lots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids" ADD CONSTRAINT "bids_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purse_transactions" ADD CONSTRAINT "purse_transactions_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purse_transactions" ADD CONSTRAINT "purse_transactions_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "owners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purse_transactions" ADD CONSTRAINT "purse_transactions_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purse_transactions" ADD CONSTRAINT "purse_transactions_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "lots"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Safety nets the application also checks.
ALTER TABLE "owners" ADD CONSTRAINT "owners_balance_non_negative" CHECK ("balance" >= 0);
ALTER TABLE "bids" ADD CONSTRAINT "bids_amount_positive" CHECK ("amount" > 0);
-- NOT VALID: enforced for every new or changed row; existing rows are left untouched.
ALTER TABLE "players" ADD CONSTRAINT "players_sold_consistent"
  CHECK (("status" = 'SOLD') = ("sold_to_owner_id" IS NOT NULL AND "sold_price" IS NOT NULL)) NOT VALID;
-- At most one player on the block per auction.
CREATE UNIQUE INDEX "lots_one_open_per_auction" ON "lots"("auction_id") WHERE "result" = 'OPEN';

-- Purse ledger: append-only for the API role, and private per owner (Row-Level Security).
CREATE OR REPLACE FUNCTION app_current_role() RETURNS text
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_role', true), '') $$;

ALTER TABLE "purse_transactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purse_transactions" FORCE ROW LEVEL SECURITY;
CREATE POLICY purse_tx_read ON "purse_transactions" FOR SELECT
  USING (
    app_rls_bypass()
    OR app_current_role() IN ('ADMIN', 'AUCTIONEER')
    OR owner_id IN (SELECT o.id FROM owners o WHERE o.user_id = app_current_user())
  );
CREATE POLICY purse_tx_insert ON "purse_transactions" FOR INSERT
  WITH CHECK (app_rls_bypass() OR app_current_role() IN ('ADMIN', 'AUCTIONEER'));
REVOKE UPDATE, DELETE, TRUNCATE ON "purse_transactions" FROM app_user;

COMMIT;
