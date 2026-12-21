# syntax=docker/dockerfile:1

# Keep in step with .bun-version; a guard test fails when they drift
ARG BUN_VERSION=1.4.4

# ─── Stage 1: Install ALL dependencies (needed for build) ───────────────────
# TODO: pin to sha256 digest for reproducible builds
FROM oven/bun:${BUN_VERSION} AS deps
WORKDIR /app

COPY package.json bun.lock ./
RUN --mount=type=cache,target=/home/bun/.bun/install/cache \
    bun install --frozen-lockfile

# ─── Stage 2: Build ──────────────────────────────────────────────────────────
# TODO: pin to sha256 digest for reproducible builds
FROM oven/bun:${BUN_VERSION} AS build
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Build the Node.js standalone server
RUN bun run build

# Bundle the maintenance scripts (seed, empty) so they can run inside the
# slim runtime image without the source tree.
RUN bun run build:scripts

# ─── Stage 3: Production dependencies only ──────────────────────────────────
# TODO: pin to sha256 digest for reproducible builds
FROM oven/bun:${BUN_VERSION} AS prod-deps
WORKDIR /app

COPY package.json bun.lock ./
# drizzle-orm lists @libsql/client (the db:studio driver) as an optional peer, so --production still installs it
RUN --mount=type=cache,target=/home/bun/.bun/install/cache \
    bun install --frozen-lockfile --production --ignore-scripts && \
    rm -rf node_modules/@libsql node_modules/libsql

# ─── Stage 4: Runtime ────────────────────────────────────────────────────────
# TODO: pin to sha256 digest for reproducible builds
FROM oven/bun:${BUN_VERSION}-slim AS runtime

LABEL org.opencontainers.image.title="Allowealth"
LABEL org.opencontainers.image.description="Personal and family financial application"
LABEL org.opencontainers.image.url="https://github.com/ivankristianto/allowealth"
LABEL org.opencontainers.image.source="https://github.com/ivankristianto/allowealth"
LABEL org.opencontainers.image.licenses="MIT"

WORKDIR /app

# Use root for image filesystem setup; drop privileges before runtime
USER root

# Copy production-only node_modules (excludes dev deps like Playwright, ESLint, etc.)
COPY --from=prod-deps --chown=bun:bun /app/node_modules ./node_modules
COPY --from=build --chown=bun:bun /app/dist ./dist
COPY --from=build --chown=bun:bun /app/package.json ./package.json

# Copy migration files (Bun SQLite migrator reads these at runtime)
COPY --from=build --chown=bun:bun /app/drizzle/sqlite ./drizzle/sqlite
COPY --from=build --chown=bun:bun /app/src/db/migrate.ts ./src/db/migrate.ts

# Copy entrypoint and healthcheck scripts
COPY --chown=bun:bun docker/entrypoint.sh /docker-entrypoint.sh
COPY --chown=bun:bun docker/healthcheck.ts /docker-healthcheck.ts
RUN chmod +x /docker-entrypoint.sh

# Create the SQLite data directory (volume is mounted here by docker-compose)
# chown here sets the image layer ownership; Docker preserves this into named volumes on first init
RUN mkdir -p /data && chown bun:bun /data

VOLUME /data

# Use the non-root user provided by the official Bun image
USER bun

# Compose environment and env_file values take precedence over image defaults. https://docs.docker.com/compose/how-tos/environment-variables/envvars-precedence/
ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_URL=/data/allowealth.db

EXPOSE 3000

# Health check: Verify the app responds with 200 OK
# The healthcheck script reads process.env.PORT at runtime and follows redirects
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD bun /docker-healthcheck.ts

ENTRYPOINT ["/docker-entrypoint.sh"]
