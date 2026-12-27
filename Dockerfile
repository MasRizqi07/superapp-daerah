FROM node:24.20.0-bookworm-slim AS deps
WORKDIR /app
RUN npm install -g pnpm@12.31.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,target=/pnpm/store pnpm install --store-dir=/pnpm/store --frozen-lockfile
FROM deps AS build
ENV NEXT_TELEMETRY_DISABLED=1 PILOT_COMPOSE=1
COPY tsconfig.json ./
COPY apps/api/src apps/api/src
COPY apps/web/app apps/web/app
COPY apps/web/public apps/web/public
COPY apps/web/next.config.mjs apps/web/tsconfig.json apps/web/
COPY packages/database packages/database
COPY packages/modules packages/modules
COPY scripts/db.mjs scripts/operator.mjs scripts/container.mjs scripts/preflight.mjs scripts/
RUN pnpm --filter api build && pnpm --filter web build
FROM node:24.20.0-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=build /app/apps/web/.next ./apps/web/.next
COPY --from=build /app/apps/web/public ./apps/web/public
COPY --from=build /app/apps/web/next.config.mjs /app/apps/web/package.json ./apps/web/
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/packages/database ./packages/database
COPY --from=build /app/scripts ./scripts
USER node
