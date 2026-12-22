-- Single-organizer auction domain replaces the multi-tenant league foundation.
-- Wrapped in a transaction so a failure leaves nothing half-applied.
BEGIN;

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'AUCTIONEER', 'OWNER');

-- CreateEnum
CREATE TYPE "AuctionStage" AS ENUM ('SETUP', 'ELITE', 'NORMAL', 'UNSOLD_ROUND', 'COMPLETED');

-- CreateEnum
CREATE TYPE "PlayerCategory" AS ENUM ('ELITE', 'NORMAL');

-- CreateEnum
CREATE TYPE "PlayerBatch" AS ENUM ('A', 'B');

-- CreateEnum
CREATE TYPE "PlayerStatus" AS ENUM ('AVAILABLE', 'SOLD', 'UNSOLD', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');

-- CreateEnum
CREATE TYPE "SkillLevel" AS ENUM ('BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'PROFESSIONAL');

-- CreateEnum
CREATE TYPE "TshirtSize" AS ENUM ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL');

-- Tenant RLS policies (from the previous migration) depend on tenant_id columns
DROP POLICY IF EXISTS tenant_isolation ON "audit_logs";
ALTER TABLE "audit_logs" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" DISABLE ROW LEVEL SECURITY;

-- DropForeignKey
ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_tenant_id_fkey";

-- DropForeignKey
ALTER TABLE "invitations" DROP CONSTRAINT "invitations_tenant_id_fkey";

-- DropForeignKey
ALTER TABLE "tenant_memberships" DROP CONSTRAINT "tenant_memberships_tenant_id_fkey";

-- DropForeignKey
ALTER TABLE "tenant_memberships" DROP CONSTRAINT "tenant_memberships_user_id_fkey";

-- DropIndex
DROP INDEX "audit_logs_tenant_id_created_at_idx";

-- AlterTable
ALTER TABLE "audit_logs" DROP COLUMN "ip",
DROP COLUMN "tenant_id",
ADD COLUMN     "auction_id" UUID;

-- AlterTable (existing accounts: former superadmins become ADMIN, everyone else OWNER)
ALTER TABLE "users" ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'OWNER';
UPDATE "users" SET "role" = 'ADMIN' WHERE "is_superadmin" = true;
ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "users" DROP COLUMN "avatar_url", DROP COLUMN "is_superadmin";

-- DropTable
DROP TABLE "invitations";

-- DropTable
DROP TABLE "tenant_memberships";

-- DropTable
DROP TABLE "tenants";

-- Multi-tenant RLS helper no longer used (single organizer)
DROP FUNCTION IF EXISTS app_current_tenant();

-- DropEnum
DROP TYPE "MembershipRole";

-- DropEnum
DROP TYPE "MembershipStatus";

-- DropEnum
DROP TYPE "TenantStatus";

-- CreateTable
CREATE TABLE "auctions" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "venue" VARCHAR(200),
    "scheduled_at" TIMESTAMPTZ(3),
    "stage" "AuctionStage" NOT NULL DEFAULT 'SETUP',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "expected_owners" INTEGER NOT NULL DEFAULT 6,
    "expected_players" INTEGER NOT NULL DEFAULT 66,
    "expected_elite" INTEGER NOT NULL DEFAULT 6,
    "expected_normal" INTEGER NOT NULL DEFAULT 60,
    "expected_batch_a" INTEGER NOT NULL DEFAULT 24,
    "expected_batch_b" INTEGER NOT NULL DEFAULT 30,
    "default_purse" INTEGER NOT NULL DEFAULT 100000,
    "elite_base_price" INTEGER NOT NULL DEFAULT 10000,
    "normal_base_price" INTEGER NOT NULL DEFAULT 2000,
    "bid_increments" JSONB NOT NULL,
    "countdown_seconds" INTEGER NOT NULL DEFAULT 30,
    "extension_seconds" INTEGER NOT NULL DEFAULT 10,
    "max_elite_per_owner" INTEGER NOT NULL DEFAULT 1,
    "batch_a_per_owner" INTEGER NOT NULL DEFAULT 4,
    "max_players_per_owner" INTEGER NOT NULL DEFAULT 11,
    "max_pairs_per_owner" INTEGER NOT NULL DEFAULT 5,
    "enforce_purse_reserve" BOOLEAN NOT NULL DEFAULT true,
    "unsold_second_round" BOOLEAN NOT NULL DEFAULT true,
    "auto_pairing" BOOLEAN NOT NULL DEFAULT false,
    "registration_fee" INTEGER NOT NULL DEFAULT 5000,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "auctions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owners" (
    "id" UUID NOT NULL,
    "auction_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "team_name" VARCHAR(80) NOT NULL,
    "mobile" VARCHAR(20),
    "photo_url" VARCHAR(300),
    "logo_url" VARCHAR(300),
    "purse" INTEGER NOT NULL,
    "tshirt_size" "TshirtSize",
    "tshirt_qty" INTEGER NOT NULL DEFAULT 1,
    "notes" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "owners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "players" (
    "id" UUID NOT NULL,
    "auction_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "photo_url" VARCHAR(300),
    "mobile" VARCHAR(20),
    "gender" "Gender",
    "skill_level" "SkillLevel",
    "city" VARCHAR(80),
    "category" "PlayerCategory" NOT NULL,
    "batch" "PlayerBatch" NOT NULL,
    "base_price" INTEGER,
    "status" "PlayerStatus" NOT NULL DEFAULT 'AVAILABLE',
    "notes" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "players_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "owners_user_id_idx" ON "owners"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "owners_auction_id_user_id_key" ON "owners"("auction_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "owners_auction_id_team_name_key" ON "owners"("auction_id", "team_name");

-- CreateIndex
CREATE INDEX "players_auction_id_category_status_idx" ON "players"("auction_id", "category", "status");

-- CreateIndex
CREATE INDEX "players_auction_id_batch_idx" ON "players"("auction_id", "batch");

-- CreateIndex
CREATE UNIQUE INDEX "players_auction_id_number_key" ON "players"("auction_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "players_auction_id_mobile_key" ON "players"("auction_id", "mobile");

-- CreateIndex
CREATE INDEX "audit_logs_auction_id_created_at_idx" ON "audit_logs"("auction_id", "created_at");

-- AddForeignKey
ALTER TABLE "owners" ADD CONSTRAINT "owners_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owners" ADD CONSTRAINT "owners_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "players" ADD CONSTRAINT "players_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


COMMIT;
