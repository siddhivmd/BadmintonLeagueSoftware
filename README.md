# ShuttleX: Badminton Player Auction (demo)

Run a badminton player auction: owners, purses, Elite and Normal players across Batch A/B, live bidding and doubles teams.
Every name, logo and record here is fictional demo data.

## Quick start
Requires Node 22+ and Docker Desktop.
```
cp apps/api/.env.example apps/api/.env          # set JWT_ACCESS_SECRET; must exist before npm install
cp apps/api/.env.test.example apps/api/.env.test
npm install
npm run db:up
cd apps/api && npx prisma migrate deploy && npx prisma db seed && cd ../..
npm run dev:api      # terminal 1
npm run dev:web      # terminal 2 → http://localhost:5173
```
Demo logins (password `Demo@1234`): `admin@demo.test`, `auctioneer@demo.test`, `owner1@demo.test` … `owner6@demo.test`.

See `IMPLEMENTATION_PROGRESS.md` for status and `CLAUDE.md` for architecture.
