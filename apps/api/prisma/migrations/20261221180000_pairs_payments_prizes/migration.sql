-- Phase 4: doubles pairs, registration payments, prizes.
BEGIN;

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER');

-- CreateTable
CREATE TABLE "pairs" (
    "id" UUID NOT NULL,
    "auction_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "name" VARCHAR(60),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pairs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pair_members" (
    "pair_id" UUID NOT NULL,
    "player_id" UUID NOT NULL,

    CONSTRAINT "pair_members_pkey" PRIMARY KEY ("pair_id","player_id")
);

-- CreateTable
CREATE TABLE "registration_payments" (
    "id" UUID NOT NULL,
    "auction_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" VARCHAR(80),
    "paid_at" TIMESTAMPTZ(3) NOT NULL,
    "note" VARCHAR(300),
    "recorded_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" VARCHAR(300),
    "voided_by_id" UUID,

    CONSTRAINT "registration_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prizes" (
    "id" UUID NOT NULL,
    "auction_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "title" VARCHAR(80) NOT NULL,
    "amount" INTEGER,
    "description" VARCHAR(500),
    "owner_id" UUID,
    "awarded_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "prizes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pairs_auction_id_owner_id_idx" ON "pairs"("auction_id", "owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "pair_members_player_id_key" ON "pair_members"("player_id");

-- CreateIndex
CREATE INDEX "registration_payments_auction_id_owner_id_idx" ON "registration_payments"("auction_id", "owner_id");

-- CreateIndex
CREATE INDEX "prizes_auction_id_position_idx" ON "prizes"("auction_id", "position");

-- AddForeignKey
ALTER TABLE "pairs" ADD CONSTRAINT "pairs_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pairs" ADD CONSTRAINT "pairs_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "owners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pair_members" ADD CONSTRAINT "pair_members_pair_id_fkey" FOREIGN KEY ("pair_id") REFERENCES "pairs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pair_members" ADD CONSTRAINT "pair_members_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_payments" ADD CONSTRAINT "registration_payments_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_payments" ADD CONSTRAINT "registration_payments_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "owners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prizes" ADD CONSTRAINT "prizes_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prizes" ADD CONSTRAINT "prizes_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "owners"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Safety nets the application also checks.
ALTER TABLE "registration_payments" ADD CONSTRAINT "registration_payments_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "registration_payments" ADD CONSTRAINT "registration_payments_void_consistent"
  CHECK (("voided_at" IS NULL) = ("void_reason" IS NULL));
ALTER TABLE "prizes" ADD CONSTRAINT "prizes_amount_non_negative" CHECK ("amount" IS NULL OR "amount" >= 0);

-- Registration payments: private per owner (Row-Level Security), never deleted by the API role.
ALTER TABLE "registration_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "registration_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY reg_pay_read ON "registration_payments" FOR SELECT
  USING (
    app_rls_bypass()
    OR app_current_role() IN ('ADMIN', 'AUCTIONEER')
    OR owner_id IN (SELECT o.id FROM owners o WHERE o.user_id = app_current_user())
  );
CREATE POLICY reg_pay_insert ON "registration_payments" FOR INSERT
  WITH CHECK (app_rls_bypass() OR app_current_role() = 'ADMIN');
-- Only voiding is an update; only admins may do it.
CREATE POLICY reg_pay_update ON "registration_payments" FOR UPDATE
  USING (app_rls_bypass() OR app_current_role() = 'ADMIN')
  WITH CHECK (app_rls_bypass() OR app_current_role() = 'ADMIN');
REVOKE DELETE, TRUNCATE ON "registration_payments" FROM app_user;

COMMIT;
