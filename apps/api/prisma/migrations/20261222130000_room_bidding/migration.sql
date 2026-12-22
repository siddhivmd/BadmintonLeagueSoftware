-- true: owners bid aloud in the room and staff enter the bids (no clock). false: owners bid on their own devices.
BEGIN;
ALTER TABLE "auctions" ADD COLUMN "room_bidding" BOOLEAN NOT NULL DEFAULT true;
COMMIT;
