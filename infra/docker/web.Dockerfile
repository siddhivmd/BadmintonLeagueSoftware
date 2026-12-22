# ShuttleX web app, served by nginx, which also proxies the API. Build context: repository root.
# docker build -f infra/docker/web.Dockerfile -t shuttlex-web .
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
RUN npm ci -w web
COPY apps/web apps/web
RUN npm run build -w web

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY infra/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
