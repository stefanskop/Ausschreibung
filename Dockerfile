# Ausschreibung als Container (z.B. Synology Container Manager, neben dem Projektmanagement)
# Image: ghcr.io/stefanskop/ausschreibung – wird bei jeder Änderung auf main gebaut.

# ---- Build: dasselbe Programmpaket wie die Testversion (ein Server-Bundle + Oberfläche) ----
FROM node:22-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY . .
RUN node scripts/paket.mjs

# ---- Laufzeit ----
FROM node:22-bookworm-slim
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8090 \
    DATA_DIR=/data \
    WEB_DIR=/app/web \
    NODE_OPTIONS=--max-old-space-size=256
WORKDIR /app
COPY --from=build /src/paket/Ausschreibung ./
VOLUME /data
EXPOSE 8090
HEALTHCHECK --interval=60s --timeout=5s CMD node -e "fetch('http://localhost:8090/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
