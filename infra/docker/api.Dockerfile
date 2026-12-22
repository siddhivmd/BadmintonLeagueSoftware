# ShuttleX API. Build context: repository root.
# docker build -f infra/docker/api.Dockerfile -t shuttlex-api .
FROM node:24-bookworm-slim AS build
WORKDIR /app
# Generating the Prisma client needs the schema; no database is contacted.
ENV DIRECT_DATABASE_URL=postgresql://build:build@localhost:5432/build
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/prisma.config.ts apps/api/
COPY apps/api/prisma apps/api/prisma
COPY apps/web/package.json apps/web/
RUN npm ci -w api
COPY apps/api apps/api
RUN npm run build -w api
# This stage also runs migrations and the optional demo seed (it has the Prisma CLI).
WORKDIR /app/apps/api

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# Production dependencies only. Scripts are skipped (prisma generate is a build step);
# argon2 is rebuilt so its native binding matches this image.
RUN npm ci -w api --omit=dev --ignore-scripts && npm rebuild argon2 && npm cache clean --force
COPY --from=build /app/apps/api/dist apps/api/dist
WORKDIR /app/apps/api
RUN mkdir -p uploads && chown node:node uploads
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/main.js"]
