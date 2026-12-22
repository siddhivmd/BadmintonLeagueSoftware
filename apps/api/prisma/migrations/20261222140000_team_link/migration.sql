-- Secret view-only link per team, so an owner can follow the auction without signing in. null = no link.
BEGIN;
ALTER TABLE "owners" ADD COLUMN "view_token" VARCHAR(64);
CREATE UNIQUE INDEX "owners_view_token_key" ON "owners"("view_token");
COMMIT;
