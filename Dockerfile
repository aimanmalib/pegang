# One image, two processes (PRD 4.16): pegang-api runs dist/bin/api.js, pegang-agent runs dist/bin/agent.js.
# Built from a clean `git archive` of HEAD by deploy/deploy.sh. Stage 1 builds; stage 2 carries only run-time files.
FROM node:22-alpine AS build
WORKDIR /app
# Toolchain only for the case where better-sqlite3 has no prebuilt binary for this platform.
RUN apk add --no-cache python3 make g++ && npm install -g pnpm@12.9.1 --no-audit --no-fund
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter web build && pnpm --filter api build \
  && rm -rf node_modules apps/*/node_modules \
  && pnpm install --frozen-lockfile --prod --filter api

FROM node:22-alpine
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 \
    PEGANG_CONFIG_DIR=/app/config PEGANG_DATA_DIR=/data PEGANG_WEB_DIST=/app/apps/web/dist
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/package.json ./apps/api/
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY config ./config
COPY content ./content
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health >/dev/null || exit 1
CMD ["node", "apps/api/dist/bin/api.js"]
