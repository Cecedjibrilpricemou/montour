# Serveur d'agence QMS : API + application web dans une seule image.
# Construction (depuis la racine du dépôt) : docker build -f deploy/agence/Dockerfile -t qms-agence .

# ── Construction ─────────────────────────────────────────────────────────
FROM node:24-alpine AS build
WORKDIR /src
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 CI=1 NG_CLI_ANALYTICS=false
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @qms/shared --workspace @qms/api --workspace @qms/web --include-workspace-root --no-audit --no-fund
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/web apps/web
RUN npm run build -w @qms/shared && npm run build -w @qms/api && npm run build -w @qms/web

# ── Dépendances d'exécution seulement ───────────────────────────────────
FROM node:24-alpine AS deps
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN npm ci --omit=dev --workspace @qms/shared --workspace @qms/api --include-workspace-root --no-audit --no-fund

# ── Image finale ────────────────────────────────────────────────────────
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3004 WEB_DIST=/app/web TZ=Africa/Conakry
RUN apk add --no-cache tzdata
COPY --from=deps /src/node_modules node_modules
COPY --from=build /src/packages/shared/package.json packages/shared/package.json
COPY --from=build /src/packages/shared/dist packages/shared/dist
COPY --from=build /src/apps/api/package.json apps/api/package.json
COPY --from=build /src/apps/api/dist apps/api/dist
COPY --from=build /src/apps/api/drizzle apps/api/drizzle
COPY --from=build /src/apps/web/dist/web/browser web
USER node
EXPOSE 3004
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=3 CMD ["node", "apps/api/dist/healthcheck.js"]
# Migrations d'abord (attend la base si besoin), puis l'API.
CMD ["sh", "-c", "node apps/api/dist/db/migrate.js && exec node apps/api/dist/main.js"]
