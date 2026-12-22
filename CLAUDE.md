# ShuttleX — badminton player auction (demo)

Single-organizer app to run badminton player auctions: 6 owners, 66 players (Elite/Normal × Batch A/B),
fixed purses, live bidding, doubles pairs. **All data is demo/fictional.** No fixtures, scoring or standings.
Progress and approved decisions: `IMPLEMENTATION_PROGRESS.md`.

## Stack
- `apps/api`: NestJS 12 (ESM, relative imports end in `.js`), Prisma 7 (`prisma-client` generator → `src/generated/prisma`, pg driver adapter), PostgreSQL 17, class-validator DTOs, Vitest.
- `apps/web`: React 19, Vite 8, Tailwind 4, TanStack Query 5, React Router 8 (declarative mode, import from `react-router`).
- npm workspaces. Docker Compose for Postgres (port 5433) and Redis (6380).

## Commands (repo root)
```
npm install              # also runs prisma generate
npm run db:up            # start Postgres + Redis
npm run db:migrate -w api   # (or: cd apps/api && npx prisma migrate deploy)
npm run db:seed          # demo data, password Demo@1234
npm run dev:api          # http://localhost:3000/api/v1, docs /api/docs
npm run dev:web          # http://localhost:5173 (proxies /api and /uploads)
npm run lint && npm run typecheck && npm test
```
e2e tests use the `shuttlex_test` database (`apps/api/.env.test`); migrations are applied, nothing is wiped.

## Architecture rules
- Modular monolith: `auth`, `users`, `auctions` (rules + readiness, pure logic in `rules.ts`), `owners`, `players`, `live` (engine: pure rules in `engine.ts`, Socket.IO gateway `/live`), `pairs`, `payments` (registration fees), `prizes`, `whatsapp` (Cloud API outbox, test mode by default, see docs/whatsapp.md), `reports` (pure renderers in `render.ts`: CSV/XLSX via fflate/PDF via pdfkit; endpoints return `StreamableFile`, which the response interceptor passes through), `storage` (`@nestjs/storage`: local or S3; served at `/uploads/*` outside the API prefix), `audit`.
- Auction `mode`: CLASSIC (Elite → Normal → unsold) or OWNERS_CHOOSE (one main round stored as stage NORMAL; owners take turns via `live/choose`; pair lots have `secondPlayerId`, sell splits the price into two ledger rows and creates a doubles pair). With `eliteWheel` (CLASSIC) the Elite round has no bidding: `live/spin` gives the next Elite player to a random team for ₹0 (`lots.wheelOwnerIds`), players with `ownTeamId` go to their own team, and web clients hold the result back until the wheel stops (`applySnapshot`). `players.grade` orders the main round: A+ → A → B. Use `poolWhere(id, stage, mode)` and `lotPlayers(lot)`.
- Live actions: REST only, via `LiveService.mutate` (locks the auction row, audits, bumps `liveVersion`, broadcasts). Sockets are push-only.
- Purse: change `owners.balance` only together with a `purse_transactions` row. Ledger and registration-payment access goes through `prisma.withUser(user, tx => …)` so RLS applies. Payments are voided, never deleted; never store card numbers.
- Roles: `ADMIN`, `AUCTIONEER`, `OWNER`. Global `JwtAuthGuard`; use `@Public()` / `@Roles(...)`. Auction access via `AuctionAccessService.assertCanView` (owners only see auctions they belong to).
- Big screen: `/display/:token` is public and read-only. `auctions.displayToken` is omitted from all queries (Prisma global `omit`); select it explicitly only in `DisplayController`.
- Owner privacy is enforced on the server (`presentOwner`, player mobile hidden). Never rely on the UI.
- Every mutation writes an audit row **in the same transaction** (`AuditService.log(tx, …)`).
- Rule fields, purses and the player list lock once `auction.stage !== 'SETUP'` (`assertInSetup`).
- Money is integer rupees. Counts are targets: report mismatches, never auto-correct.
- Response envelope `{ data }` / `{ data, meta }`; errors `{ error: { code, message, details? } }`.
- DTOs: write the full Create DTO; derive Update with `PartialType` from `@nestjs/swagger` (never override inherited validators).
- API runs as restricted DB role `app_user`; migrations/seed use `DIRECT_DATABASE_URL` (owner role).

- Handlers that send their own body (files, plain-text challenges) use `@SetMetadata(RAW_RESPONSE, true)`; the response interceptor skips them.
- WhatsApp messages are enqueued with `WhatsAppService.enqueue(tx, …)` inside the event's transaction; only to opted-in owners.
- Vercel demo (shuttlex-demo.vercel.app, public): `vercel.json` Services (web + api), Neon Postgres. The API build runs `nest build` then `scripts/bundle.mjs` (esbuild to one ESM file; Vercel's runtime can't require() ESM). `main.ts` must not top-level-await bootstrap. Uploads not persisted.
- Deploy: `docker-compose.prod.yml` + `docs/deploy.md`. Socket.IO uses Redis when `REDIS_URL` is set; clients are websocket-only.

## Conventions
- Migrations: write by hand via `prisma migrate diff`, wrap in `BEGIN; … COMMIT;`. Never edit applied migrations.
- Web: data via `lib/api.ts` + React Query; shared UI in `components/ui.tsx`; money via `lib/format.ts`.
- Keep loading/empty/error states and confirm dialogs for destructive actions.
- Never commit `.env*` (only `.env.example`, `.env.test.example`).
