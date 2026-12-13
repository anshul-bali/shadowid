# Multi-stage build for ShadowID 2.0 (x86_64 & arm64, non-root 10001:10001)
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_APP_URL=http://127.0.0.1:3100
ARG NEXT_PUBLIC_APP_NAME=ShadowID
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_APP_NAME=$NEXT_PUBLIC_APP_NAME
ENV NODE_OPTIONS="--max-old-space-size=512"
RUN npm run build && npm run build:worker && npm prune --omit=dev

FROM node:22-bookworm-slim AS web
RUN groupadd -g 10001 shadowid && useradd -u 10001 -g 10001 -m -s /usr/sbin/nologin shadowid && mkdir -p /var/lib/shadowid/storage && chown -R 10001:10001 /var/lib/shadowid
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=10001:10001 /app/.next/standalone ./
COPY --from=build --chown=10001:10001 /app/.next/static ./.next/static
COPY --from=build --chown=10001:10001 /app/public ./public
USER 10001:10001
EXPOSE 3000
CMD ["node", "server.js"]

FROM node:22-bookworm-slim AS worker
RUN groupadd -g 10001 shadowid && useradd -u 10001 -g 10001 -m -s /usr/sbin/nologin shadowid
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=10001:10001 /app/package.json /app/package-lock.json ./
COPY --from=build --chown=10001:10001 /app/node_modules ./node_modules
COPY --from=build --chown=10001:10001 /app/dist-worker ./dist-worker
USER 10001:10001
CMD ["node", "dist-worker/worker/index.js"]
