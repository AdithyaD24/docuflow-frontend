# syntax=docker/dockerfile:1.7
# Static SPA served by nginx, which also reverse-proxies /api to the backend (same origin, so
# refresh/CSRF cookies stay first-party). Configure with API_UPSTREAM and S3_ORIGIN at runtime.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.29-alpine AS runtime
USER root
RUN apk upgrade --no-cache
USER nginx
COPY infra/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
ENV API_UPSTREAM=http://api:8000 \
    REALTIME_UPSTREAM=http://realtime:8001 \
    S3_ORIGIN=http://localhost:9000 \
    NGINX_ENVSUBST_FILTER="^(API_UPSTREAM|REALTIME_UPSTREAM|S3_ORIGIN)$"
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
