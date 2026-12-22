# Implementation progress — ShuttleX (badminton player auction, demo)

All data, names, logos and photos are demo/fictional.

## Decisions (approved 2026-12-21, "all defaults")
- Single organizer, several auctions over time. Roles: **Admin, Auctioneer, Owner**. No public sign-up.
- Counts are admin-configurable targets; mismatches are **flagged, never auto-corrected**.
- Brief conflict kept visible: Batch A 24 + Batch B 30 = 54 ≠ 66 players. Demo data uses A 36 / B 30.
- Squad = 11 players (5 pairs + 1 reserve). Each owner must buy 4 Batch A players. Batch B players are bought.
- Owners bid from their phones and the auctioneer can bid for them. The auctioneer confirms "Sold".
- Unsold players: second round at the same base price. Purse reserve rule on.
- Money in whole ₹. Demo defaults: purse ₹1,00,000, Elite ₹10,000, Normal ₹2,000, increments +₹500 below ₹10k, then +₹1,000.
- Pairs: any 2 of an owner's players. Registration payments recorded by hand. Prizes go to teams.
- WhatsApp: build against the Meta Cloud API in test mode until credentials exist.
- Undo sale is allowed at any time (audited). The projector view is a read-only secret link. Exports: CSV, Excel, PDF.

## Phases
| # | Scope | Status |
|---|-------|--------|
| 1 | Foundation: roles, auctions + rules, owners, players + photos, CSV import, readiness checks | ✅ Done |
| 2 | Auction engine: live bidding (Socket.IO), timer, Elite → random Normal → unsold round, purse ledger, undo sale | ✅ Done |
| 3 | Full-screen auction display, owner dashboard, admin dashboard | ✅ Done |
| 4 | Doubles pairs, registration payments, T-shirt report, prizes | ✅ Done |
| 5 | Reports and exports (CSV, Excel, PDF) | ✅ Done |
| 6 | WhatsApp, S3 storage, Docker/deploy, security review | ✅ Done |
| 7 | "Owners choose" auction mode: owners take turns picking Elite/Normal, pair lots | ✅ Done |

## Phase 1 — what exists
**API** (`apps/api`, NestJS 12 + Prisma 7 + Postgres)
- Auth: login, rotating refresh tokens (httpOnly cookie, reuse detection), logout, forgot/reset password. Admin-created accounts get a one-time setup link (7 days).
- `users`: admin manages staff accounts, activation and setup links.
- `auctions`: create/update rules; rule fields lock once the stage leaves SETUP; `GET /auctions/:id/readiness` returns counts plus error/warning checks.
- `owners`: add (creates the login), edit, photo, setup link, remove (SETUP only). Owners see other owners' public fields only.
- `players`: CRUD, sequential numbers, independent category/batch, base-price override, photo upload (magic-byte check, 2 MB), all-or-nothing CSV import, bulk category/batch change, filters/sort/pagination. Sold players' category/batch/price are locked. Mobile numbers are hidden from owners.
- Audit log for every change (`GET /auctions/:id/audit-logs`, admin only).
- Swagger at `/api/docs`.

**Web** (`apps/web`, React 19 + Vite + Tailwind 4): login, set/reset password, auctions list, auction overview (stats + readiness), owners, players (filters, bulk, import, photo), rules & settings (increment tiers editor), activity log, staff accounts. Owner view: my team card, read-only players/owners. Responsive, light/dark.

**Database changes:** migration `20261221090000_auction_foundation` replaced the multi-tenant tables (tenants, memberships, invitations) with `auctions`, `owners`, `players`, and added `users.role`. It is atomic (BEGIN/COMMIT).

**Tests:** 9 unit (rules, CSV) + 26 e2e (auth, roles, owner privacy, players, CSV, uploads, readiness, locking, audit). Lint and typecheck are clean.

## Phase 2 — what exists
**API** (`src/live`)
- Pure rules in `engine.ts`: next bid amount, purse reserve, max bid, bid blockers (squad full, Elite limit, Batch A limit, places kept for required Batch A, purse).
- Every live action locks the auction row, runs in one transaction, writes an audit row, bumps `liveVersion`, then pushes the new snapshot over Socket.IO (`/live` namespace, JWT checked in middleware, rooms per auction).
- Flow: start (readiness errors block; an admin may override, recorded) → Elite players in number order (or picked) → advance → Normal players drawn at random → advance (waiting players become unsold) → unsold round, one more turn each, random → completed.
- Bids: the client must send exactly the next amount, so simultaneous bids cannot both win (`BID_OUTDATED`). Late bids extend the clock to the extension time. Bids are rejected when paused or after time is up. The auctioneer confirms the sale; unsold only when there are no bids; cancel returns the player to the pool.
- Purse: `owners.balance` changes only together with a `purse_transactions` row (opening, purchase, refund, adjustment). The ledger is append-only for the API role and private per owner through Row-Level Security (`prisma.withUser`). Admin adjustments need a reason; a balance can never go below 0 (DB check).
- Undo sale (staff, any time, reason required): refund, lot marked UNDONE, player back to the current round if it is theirs, else to the unsold pool.
- Rate limits are per user (owners share the venue Wi-Fi).

**Web:** Live auction page (staff controls incl. floor bids for any team; owner bid button with the reason when blocked; timer synced to server time; team table with balance, squad and max bid), Purse ledger page (owner: own team; staff: filter; admin: adjust), Players page shows buyer/price and Undo sale.

**Database changes:** migration `20261221120000_live_engine`: `lots`, `bids`, `purse_transactions`, live fields on `auctions`, sale fields on `players`, `owners.balance`; one open lot per auction (partial unique index); balance ≥ 0 and sold-field consistency checks; RLS and append-only grants on the ledger.

**Demo:** `npm run db:seed` also resets the demo auction to setup (lots, bids, ledger cleared), so the live auction can be rehearsed again.

**Tests:** 18 unit + 29 e2e (adds full live flow, privacy incl. RLS, timer/pause, concurrent bids, socket auth and push).

## Phase 3 — what exists
**Big screen** (`/display/:token`, no login): secret read-only link per auction. Admin creates, replaces or turns it off (Overview → Big screen); replacing or removing cuts off open screens at once. Shows the player on the block, bid, leader, clock, team purses, top buys between players and a SOLD splash after each sale. The token is omitted from every query by default (Prisma global `omit`) and only the staff link endpoint reads it. Public endpoint is rate limited and gives the same 404 for malformed and unknown links.

**Admin/auctioneer dashboard** (Overview once started): progress, money (spent, average Elite/Normal), every team's balance and what it still needs, top buys, recent activity (admin), big-screen link card.

**Owner dashboard** (Overview): purse left, spent, max bid now, squad and Batch A still needed, my squad, my details. Owners can edit only their mobile, T-shirt size/quantity and photo (`PATCH /auctions/:id/owners/me`, `POST …/owners/me/photo`).

**Squads page** for everyone in the auction (`GET /auctions/:id/squads`), updates by itself after each sale.

**Database changes:** migration `20261221150000_display_link` adds `auctions.display_token` (unique).

**Tests:** 18 unit + 33 e2e (adds screen link management, token never leaking, screen socket scope and cut-off, squads, owner self-service limits).

## Phase 4 — what exists
**Doubles pairs** (`src/pairs`, page "Doubles pairs"): any two players the same team bought; a player is in at most one pair (unique in the DB); up to `maxPairsPerOwner` per team (team row locked while checking). Owners manage their own team, staff any team. "Pair automatically" (only when the auto-pairing rule is on) pairs unpaired players by price. Undoing a sale breaks up that player's pair (recorded in the audit row).

**Registration fees** (`src/payments`, page "Registration fees"): admins record payments received outside the app (cash, UPI, bank transfer, cheque, other) and void mistakes with a reason; nothing is deleted. Each team shows paid / due / status (paid, part paid, not paid, paid too much — reported, never corrected). Owners see only their own team; enforced in the API and by RLS (insert and void: admin only; no deletes). References that look like card numbers are refused; no payment processing.

**T-shirts** (staff page): quantity per size, every owner's size, and owners with no size.

**Prizes** (`src/prizes`, page "Prizes"): admins add, edit, order, remove and award prizes to teams (or take an award back). Everyone in the auction sees them.

**Database changes:** migration `20261221180000_pairs_payments_prizes`: `pairs`, `pair_members`, `registration_payments` (RLS, no deletes, amount > 0, void needs a reason), `prizes` (amount ≥ 0).

**Demo:** `npm run db:seed` also creates demo prizes (₹25,000 / ₹15,000 / ₹5,000) and demo fee payments (3 paid, 1 part paid, 2 not paid), and clears pairs when it resets the demo auction.

**Tests:** 21 unit + 40 e2e (adds pair rules incl. a race for the last pair place, payment privacy in API and DB, card-number guard, T-shirt report, prizes).

## Phase 5 — what exists
**Reports** (`src/reports`, page "Reports & exports"): `GET /auctions/:id/reports/:report?format=csv|xlsx|pdf` downloads a file built at that moment.

| Report | Who | Notes |
|---|---|---|
| results | everyone in the auction | mobile column for staff only |
| squads, pairs | everyone in the auction | grouped by team |
| ledger, registration | everyone in the auction | owners get only their own team (API filter + RLS) |
| tshirts | staff | |
| activity | admin | full audit trail |

**Formats:** one pure renderer per format (`render.ts`, unit tested). CSV has a UTF-8 BOM for Excel and defuses formula injection. Excel is written directly as a small XLSX (bold frozen header, filter, number format) with `fflate`; `exceljs` was rejected because its dependencies have known vulnerabilities. PDF uses `pdfkit` (A4, repeated header, page numbers; amounts as "Rs" because the built-in PDF fonts have no ₹). Times are Indian time. File names are ASCII: `{auction}-{report}-{date}.{ext}`.

**Database changes:** none.

**Tests:** 26 unit + 45 e2e (adds renderers, report access rules, owner-only ledger/fees, hidden mobiles, Excel/PDF validity).

## Phase 6 — what exists
**WhatsApp** (`src/whatsapp`, admin page "WhatsApp"): official Cloud API only. A sale and a recorded payment write a message to the `whatsapp_messages` outbox in the same transaction; a sender in each API instance claims due rows with `SKIP LOCKED` and retries rate limits/server errors with backoff. Owners must opt in (own profile, or admin/auctioneer after the owner agreed). Test mode (default) records messages without sending. Signed webhook (`/api/v1/webhooks/whatsapp`, HMAC with the app secret) moves delivery status forward. Admin can send a reminder to all owners and retry failed messages. Setup: `docs/whatsapp.md`.

**Storage**: `@nestjs/storage` (first-party, no extra dependencies). Local disk or any S3-compatible bucket (`STORAGE_DRIVER=s3`, server-side encryption). Image URLs stay `/uploads/...` and are streamed by the API, so buckets stay private. Checked against an S3-compatible test server (upload, serve, replace deletes the old object).

**Scaling and deploy**: Socket.IO Redis adapter when `REDIS_URL` is set (checked: 8 of 8 live updates reached a client while 2 replicas served the requests). Dockerfiles (`infra/docker`), nginx with CSP and security headers (`infra/nginx`), `docker-compose.prod.yml` (Postgres, Redis, migration job, 2 API replicas, web), `.env.production.example`, `docs/deploy.md`. Stack built and run locally: migrations, demo seed, sign-in, uploads, deep links all work.

**Security review fixes**: demo seed refuses `NODE_ENV=production` without `ALLOW_DEMO_SEED=true` and no longer re-activates users; staff notes on players and owners hidden from owners; a new password-reset request voids older links and the email is sent in the background (no timing leak); live sockets end when the access token expires (deactivated users cannot reconnect); `WEB_ORIGIN` required in production; `TRUST_PROXY` configurable; production DB role gets CONNECT only.

**Also in this phase (on request)**: auctioneers can add/edit owners and send login links (removing stays admin-only); the Add owner form can pick an existing owner login, so one person can own teams in several auctions; 66 demo players added to "Badminton Auction 2027".

**Database changes:** migration `20261221210000_whatsapp_outbox`: `owners.whatsapp_opt_in`, `whatsapp_messages` (digits-only numbers, no delete/truncate for the app role).

**Tests:** 34 unit + 50 e2e (adds WhatsApp templates/signature/state, test and live sending with a fake Cloud API, webhook signature, upload path safety, reset-link expiry, hidden notes, auctioneer owner permissions).

## Phase 7 — what exists
- Auction rule `mode`: **CLASSIC** (Elite round → random Normal → unsold round) or **OWNERS_CHOOSE**; set in Settings, locked once started. Existing auctions stay Classic.
- Owners choose: one **Main round** (stored as stage NORMAL) over every player. Fixed rotation by owner join order (`auctions.turn_index`); owners with full squads are skipped (`currentTurn` in `engine.ts`).
- `POST /auctions/:id/live/choose` `{ pick: ELITE | NORMAL | PAIR, playerIds? }`: only the owner whose turn it is, or staff on their behalf (`NOT_YOUR_TURN` otherwise). Elite/Normal draw a random available player (`ELITE_LIMIT` if the team has its Elite). The auctioneer's “Draw” button is hidden in this round; unsold round works as before.
- Pair lot: two named available players; base price = sum; the chooser must be able to take both (all squad/batch/pair/purse rules, reserve counts 2 slots). Sale: two PURCHASE ledger rows (price split, odd rupee to the first player), both players SOLD, one doubles pair created for the winner. Unsold: both UNSOLD. Undo works per player (refunds that player's share, breaks the pair).
- Lots store `pick`, `picked_by_owner_id`, `second_player_id` (DB check keeps pair lots consistent). Snapshot adds `mode`, `turn`, `availableByCategory`, lot `secondPlayer`/`pick`/`pickedByTeamName`, team `pairs`.
- Web: turn panel (Elite / Normal / Doubles pair… picker), pair shown on the block, big screen and last result; Pairs column; Settings mode select.
- Tests: engine unit tests (pair blocker, split, turns); `test/owners-choose.e2e-spec.ts`. Demo: “Demo Owners-Choose Auction” (3 demo owners, 18 demo players).

## Elite wheel, grades and TV animations (22 Dec 2026, on request)
- Settings: "Elite players by spinning wheel" (`auctions.elite_wheel`, CLASSIC only, locked once started). The Elite round then has no bidding: `POST /auctions/:id/live/spin` gives the next Elite player to a random team that has none, for ₹0. A player with "Owner of team" set goes to that team first, without a spin. Undo sale puts a player back on the wheel.
- "Bidding order" on a player (`players.grade`): the main round draws A+ first, then A, then B, then players without one.
- Big screen: wheel with logos, player photo in the middle while bidding, crossed rackets that hit a shuttlecock on each bid, drifting shuttlecocks ("Stop animation" turns them off). All screens hold a wheel result back until the wheel stops.
- Migration `20261222160000_elite_wheel`. Tests: `test/elite-wheel.e2e-spec.ts`, `engine.spec.ts`.

## Known gaps / next
- No email provider: reset/invite emails are logged in development and dropped in production; admins share login links instead.
- Rate limits are per API instance (not shared through Redis).
- `npm audit`: 3 high advisories, all `effect` (ReDoS) inside Prisma 7's own tooling, not reachable from requests. The only offered fix is downgrading to Prisma 6; waiting for an upstream Prisma update.
- Bids are public within an auction by design.
