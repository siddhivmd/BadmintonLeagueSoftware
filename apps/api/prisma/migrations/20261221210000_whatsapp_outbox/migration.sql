-- WhatsApp outbox (Cloud API template messages) and owner opt-in.
BEGIN;

-- CreateEnum
CREATE TYPE "WhatsAppStatus" AS ENUM ('TEST', 'SKIPPED', 'QUEUED', 'SENT', 'DELIVERED', 'READ', 'FAILED');

-- AlterTable
ALTER TABLE "owners" ADD COLUMN     "whatsapp_opt_in" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "whatsapp_messages" (
    "id" UUID NOT NULL,
    "auction_id" UUID,
    "owner_id" UUID,
    "to_number" VARCHAR(20),
    "template" VARCHAR(80) NOT NULL,
    "language" VARCHAR(10) NOT NULL DEFAULT 'en',
    "params" JSONB NOT NULL,
    "preview" VARCHAR(500) NOT NULL,
    "status" "WhatsAppStatus" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3),
    "provider_message_id" VARCHAR(128),
    "error" VARCHAR(500),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "sent_at" TIMESTAMPTZ(3),

    CONSTRAINT "whatsapp_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_messages_provider_message_id_key" ON "whatsapp_messages"("provider_message_id");

-- CreateIndex
CREATE INDEX "whatsapp_messages_auction_id_created_at_idx" ON "whatsapp_messages"("auction_id", "created_at");

-- CreateIndex
CREATE INDEX "whatsapp_messages_status_next_attempt_at_idx" ON "whatsapp_messages"("status", "next_attempt_at");

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "owners"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- E.164 digits only (no "+", spaces or dashes), as the Cloud API expects.
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_to_number_digits" CHECK ("to_number" IS NULL OR "to_number" ~ '^[0-9]{8,15}$');
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_attempts_nonneg" CHECK ("attempts" >= 0);

-- The message log is a record: the app may add and update rows, never remove them.
REVOKE DELETE, TRUNCATE ON "whatsapp_messages" FROM app_user;

COMMIT;
