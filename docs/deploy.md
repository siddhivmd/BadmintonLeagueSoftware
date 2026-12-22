# Deploying ShuttleX

The repository ships a production-style Docker setup for one host: Postgres, Redis, a migration job, **two API replicas** and nginx serving the web app.

```
cp .env.production.example .env.production      # fill in real secrets; never commit it
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

The app is then on `http://<host>:${HTTP_PORT}` (default 8080). Put HTTPS in front (load balancer, Caddy, Cloudflare…): the refresh cookie is `Secure`, so sign-in needs HTTPS outside `localhost`. If something else proxies in front of nginx, set `TRUST_PROXY=2`.

Optional demo data (refused in production unless explicitly allowed):
```
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm -e ALLOW_DEMO_SEED=true migrate npx prisma db seed
```

## What runs

| Service | Notes |
|---|---|
| `postgres` | First start creates `app_user` (password `APP_DB_PASSWORD`) with CONNECT only; migrations grant table access. Row-Level Security applies to it. |
| `redis` | Socket.IO adapter: live updates reach clients on every API replica. |
| `migrate` | `prisma migrate deploy` as the owner role, then exits. The API waits for it. |
| `api` ×2 | Non-root, production dependencies only, health-checked. Websocket-only live updates, so no sticky sessions. |
| `web` | nginx (unprivileged): static app, `/api`, `/uploads`, `/socket.io` proxied to the API; CSP and security headers. |

## Settings

See `.env.production.example`. Required: `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `JWT_ACCESS_SECRET` (32+ chars), `WEB_ORIGIN`.

**Photos.** `STORAGE_DRIVER=local` keeps them in the `uploads` volume (fine for one host). For several hosts use `STORAGE_DRIVER=s3` with any S3-compatible bucket (AWS S3, Cloudflare R2, MinIO…): `S3_BUCKET`, `S3_REGION`, optional `S3_ENDPOINT` / `S3_FORCE_PATH_STYLE` / `S3_PREFIX`, and `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`. Keep the bucket **private**: the API streams images at `/uploads/...`. Objects are written with server-side encryption (AES256).

**WhatsApp.** Test mode by default; see `docs/whatsapp.md`.

**Email.** No email provider is configured yet: in production, reset/invite emails are dropped and admins share login links from the Owners and Staff pages.

## Before real use

- Back up the `pgdata` volume (or use managed Postgres with backups).
- Rotate every secret from the example file; keep `.env.production` out of git.
- Rate limits are kept per API instance (each replica counts separately).
