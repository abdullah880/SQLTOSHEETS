# Multi-stage Dockerfile — [18] §3 (build once, run as non-root).
# Sandbox note: no Docker daemon here; this file is the build recipe for
# the real CI (ci.yml deploy job builds it and pushes to GHCR).
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile

FROM node:22-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN corepack enable && pnpm -r build

FROM node:22-slim AS runtime
ENV NODE_ENV=production
RUN useradd -r -u 1001 appuser
WORKDIR /app
COPY --from=build --chown=appuser /app ./
USER appuser
HEALTHCHECK --interval=30s --timeout=5s CMD node healthcheck.js
CMD ["node", "apps/web/dist/server.js"]
