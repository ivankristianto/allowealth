---
title: Self-Host Allowealth
description: Run Allowealth on infrastructure you control.
draft: false
head: []
sidebar:
  label: Self-Host
  order: 2
audience:
  - admin
  - developer
---

Self-host Allowealth when you want full control over data, updates, and deployment.

## Who self-hosting is for

- Teams comfortable managing their own runtime, secrets, and backups
- Organizations that need private networking, custom domains, or data residency controls
- Developers who want to evaluate or extend Allowealth before rolling it out

## Prerequisites

- [Docker Engine 24+](https://docs.docker.com/engine/install/)
- [Docker Compose v2](https://docs.docker.com/compose/install/)
- `openssl` available on the host (for generating secrets — included by default on most Linux distributions and macOS)
- Google OAuth credentials for your domain
- Cloudflare Turnstile site and secret keys

The `bun run docker:start` helper additionally needs Bun and Node. If your host only has Docker (typical for a Dokploy VPS), use the **Manual setup** subsection below to generate secrets with `openssl` only.

## Recommended: pre-built image

Allowealth publishes a multi-arch container image to GitHub Container Registry on every release: [`ghcr.io/ivankristianto/allowealth:latest`](https://github.com/ivankristianto/allowealth/pkgs/container/allowealth). The repository ships a production Compose file (`docker/docker-compose.prod.yml`) that consumes this image, so you do not need to build anything locally.

If you would rather build the image from source, see [Build from source](#build-from-source) below.

## Quick start

```bash
# 1. Clone the repository (any commit on main; the image is versioned separately)
git clone https://github.com/ivankristianto/allowealth.git
cd allowealth

# 2. First run: create .env and generate secrets (exits after setup)
bun run docker:start

# 3. Edit .env with your OAuth/Turnstile values

# 4. Pull the latest published image and start the stack
docker compose -f docker/docker-compose.prod.yml pull
docker compose -f docker/docker-compose.prod.yml up -d
```

`bun run docker:start` is only used the first time to scaffold `.env` and generate `BETTER_AUTH_SECRET`, `EMAIL_ENCRYPTION_KEY`, and `INSTALLER_SECRET`. After secrets are in place you run `docker compose` directly against the prod file. When setup creates a new `.env`, it also writes the optional legacy `COOKIE_SIGNING_SECRET` entry. Better Auth signs cookies with `BETTER_AUTH_SECRET`.

The app runs at `http://localhost:3000` by default.

### Manual setup (no Bun required)

Use this path on a Docker-only host (e.g., a Dokploy VPS) where you do not want to install Bun or Node:

```bash
# 1. Fetch the prod compose file and env template directly from GitHub
mkdir allowealth && cd allowealth
curl -fsSL -o docker-compose.prod.yml \
  https://raw.githubusercontent.com/ivankristianto/allowealth/main/docker/docker-compose.prod.yml
curl -fsSL -o .env \
  https://raw.githubusercontent.com/ivankristianto/allowealth/main/docker/.env.example

# 2. Generate secrets with openssl
echo "BETTER_AUTH_SECRET=$(openssl rand -base64 48)"     >> .env
echo "EMAIL_ENCRYPTION_KEY=$(openssl rand -base64 32)"   >> .env
echo "INSTALLER_SECRET=$(openssl rand -base64 32 | tr -d '=+/' | cut -c1-32)" >> .env

# 3. Edit .env: replace any lingering placeholder lines for the three secrets
#    above, then fill in PUBLIC_URL, GOOGLE_CLIENT_*, TURNSTILE_*, REDIS_PASSWORD.

# 4. Pull and start (the compose file references ../.env by default; mirror that
#    layout or override `env_file:` in the compose file to point at ./.env)
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

Save the `INSTALLER_SECRET` value — you will need it on the first-run setup page.

## First-run setup

When the app starts with an empty database, the installer guides you through creating the first workspace and admin account.

1. Open your `PUBLIC_URL` (e.g., `http://localhost:3000`)
2. The app redirects to `/installer` — fill in:
   - Workspace name
   - Admin full name, email, and password
   - Installer secret (if you set `INSTALLER_SECRET` in `.env`)
3. Submit the form to complete setup
4. Sign in with the admin credentials you created

The installer only appears when no users exist. After setup, `/installer` redirects to the login page.

## Environment variables

The following variables are required for production:

| Variable                    | Required | Description                                                |
| --------------------------- | -------- | ---------------------------------------------------------- |
| `PUBLIC_URL`                | Yes      | Origin users access (e.g., `https://finances.example.com`) |
| `BETTER_AUTH_SECRET`        | Yes      | Long random string for auth signing                        |
| `EMAIL_ENCRYPTION_KEY`      | Yes      | Base64 32-byte key for encrypted secrets                   |
| `GOOGLE_CLIENT_ID`          | Yes      | Google OAuth client ID                                     |
| `GOOGLE_CLIENT_SECRET`      | Yes      | Google OAuth client secret                                 |
| `PUBLIC_TURNSTILE_SITE_KEY` | Yes      | Cloudflare Turnstile site key                              |
| `TURNSTILE_SECRET_KEY`      | Yes      | Cloudflare Turnstile secret key                            |

Optional variables:

| Variable           | Default                 | Description                                      |
| ------------------ | ----------------------- | ------------------------------------------------ |
| `DATABASE_URL`     | `/data/allowealth.db`   | SQLite path inside container                     |
| `SIGNUP_MODE`      | `invite_only`           | `invite_only` or `public` registration           |
| `EMAIL_MODE`       | `console`               | `console` logs emails, `real` sends via provider |
| `CACHE_DRIVER`     | `redis`                 | `redis`, `memory`, or `upstash`                  |
| `REDIS_PASSWORD`   | `changeme`              | Redis password (internal Docker network)         |
| `PUBLIC_SITE_URL`  | `https://allowealth.io` | Marketing site URL                               |
| `CLIENT_IP_HEADER` | unset                   | Proxy header with the client IP (see below)      |

See `docker/.env.example` for email provider and cache configuration options.

## Volume persistence

SQLite lives at `/data/allowealth.db` inside the container, backed by a named Docker volume (`allowealth-data`). The volume persists across container restarts and image updates.

### Backup

```bash
docker compose -f docker/docker-compose.prod.yml stop app
docker run --rm \
  -v allowealth-data:/data \
  -v "$(pwd)":/backup \
  busybox sh -c 'tar czf /backup/allowealth-backup-$(date +%Y%m%d).tar.gz -C / data'
docker compose -f docker/docker-compose.prod.yml start app
```

Stop the app before backing up. SQLite uses WAL mode, so live backups can miss recent changes.

### Restore

```bash
docker compose -f docker/docker-compose.prod.yml stop app
docker run --rm \
  -v allowealth-data:/data \
  -v "$(pwd)":/backup \
  busybox tar xzf /backup/allowealth-backup-YYYYMMDD.tar.gz -C /
docker compose -f docker/docker-compose.prod.yml start app
```

## Reverse proxy

Allowealth listens on port 3000 inside the container. Both compose files publish it on `127.0.0.1` only, so the reverse proxy has to run on the same host (or use a Cloudflare Tunnel). A proxy in another container or on another machine cannot reach it until you change the `ports:` binding.

### Nginx example

```nginx
server {
    listen 443 ssl;
    server_name finances.example.com;

    # SSL configuration here

    location / {
        proxy_pass http://localhost:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Caddy and Traefik work equally well. Set `PUBLIC_URL` to the final HTTPS origin your proxy serves.

### Client IPs behind a proxy

Login, sign-up and password-reset rate limits are tracked per client IP. By default Allowealth uses the address of the connection it receives and ignores forwarding headers, because any client can send them. Behind a reverse proxy, that address is the proxy, so every user would share one limit: ten failed logins from anyone would lock everyone out for 15 minutes.

Set `CLIENT_IP_HEADER` to the header your proxy fills with the real client IP:

| Proxy                                                                     | `CLIENT_IP_HEADER` |
| ------------------------------------------------------------------------- | ------------------ |
| Cloudflare (proxied DNS or Cloudflare Tunnel)                             | `cf-connecting-ip` |
| Nginx with `proxy_set_header X-Real-IP $remote_addr;` (the example above) | `x-real-ip`        |

```dotenv
CLIENT_IP_HEADER=cf-connecting-ip
```

:::caution
Only set `CLIENT_IP_HEADER` when Allowealth is reachable **exclusively** through that proxy. The proxy overwrites the header, but anyone who can connect to the app port directly can send it with any value and bypass the rate limits. The compose files bind the port to `127.0.0.1` for this reason. If you change that binding to reach the app from another host, either:

- firewall the port so only the proxy can reach it (for Cloudflare, allow only [Cloudflare's IP ranges](https://www.cloudflare.com/ips/)), or
- use a Cloudflare Tunnel, which needs no published port at all.
  :::

To check the setting, sign in and open **Security → Active Sessions**. If your session shows the proxy's address instead of your own IP, `CLIENT_IP_HEADER` is missing or wrong.

## Updates

The prod compose file tracks the `:latest` tag and has `pull_policy: always`, so updating is a two-step operation:

```bash
docker compose -f docker/docker-compose.prod.yml pull
docker compose -f docker/docker-compose.prod.yml up -d
```

No `git checkout` or rebuild is required — Compose fetches the new image from GHCR and recreates the `app` container. Migrations run automatically when the container starts.

### Backups before an update

When an update has migrations to apply, the container first writes a copy of the database to `/data/allowealth.db.pre-migration-<date>-<time>` and checks it with `PRAGMA integrity_check`. The copy includes recent changes that are still in the WAL file, and it is safe while another container is using the database. If the copy or the check fails, the container stops without migrating. A start without pending migrations makes no copy.

The volume needs free space for one more copy of the database, plus room for the migration itself. The five newest copies are kept.

To go back to a copy, stop the app, put the copy in place and start the release you ran before the update. The new release would migrate the copy again.

```bash
docker compose -f docker/docker-compose.prod.yml stop app
docker run --rm -v allowealth-data:/data busybox ls /data

# Replace the date and time with the ones from the list
docker run --rm -v allowealth-data:/data busybox sh -c '
  set -e
  cd /data
  backup=pre-migration-YYYYMMDD-HHMMSS
  test -f "allowealth.db.$backup"
  rm -f allowealth.db-wal allowealth.db-shm
  cp "allowealth.db.$backup" allowealth.db
  if [ -f "allowealth.db-wal.$backup" ]; then cp "allowealth.db-wal.$backup" allowealth.db-wal; fi
  chown 1000:1000 allowealth.db*
'

# The version you ran before the update
APP_IMAGE_TAG=vX.Y.Z docker compose -f docker/docker-compose.prod.yml up -d
```

Changes made after the copy are lost. Copies from v0.62.0 and earlier can have `-wal` and `-shm` files beside them, and the commands above restore the `-wal` file too.

### Pinning a specific version

To pin to a known-good release instead of tracking `:latest`, set `APP_IMAGE_TAG`. The variable is only honoured for that single shell invocation, so persistence depends on how you set it:

- **Per-invocation (not persisted)** — fine for one-off rollbacks; the next plain `docker compose pull` returns to `:latest`.

  ```bash
  APP_IMAGE_TAG=v0.29.8 docker compose -f docker/docker-compose.prod.yml pull
  APP_IMAGE_TAG=v0.29.8 docker compose -f docker/docker-compose.prod.yml up -d
  ```

- **Persistent via `.env`** — add `APP_IMAGE_TAG=v0.29.8` to the same `.env` file the app uses. Compose loads `.env` automatically and will keep using that tag until you change it.
- **Persistent via the compose file** — edit `docker/docker-compose.prod.yml` and replace `${APP_IMAGE_TAG:-latest}` with the version tag from the [container registry](https://github.com/ivankristianto/allowealth/pkgs/container/allowealth).

## Database management

### Run migrations manually

This applies pending migrations without the checked backup that a container start makes.

```bash
docker exec allowealth-app bun run src/db/migrate.ts
```

### Seed with demo data

The image ships pre-bundled maintenance scripts in `/app/dist/scripts/`. Seed writes demo workspaces, users, and transactions, so it is gated by `ALLOW_SEED=true` whenever `NODE_ENV=production` (which is the default for this image).

```bash
# Default length: see Seeded Data in the README (https://github.com/ivankristianto/allowealth#seeded-data)
docker exec -e ALLOW_SEED=true allowealth-app bun /app/dist/scripts/seed.js --yes

# Custom options
docker exec -e ALLOW_SEED=true allowealth-app bun /app/dist/scripts/seed.js --yes --months=3
docker exec -e ALLOW_SEED=true allowealth-app bun /app/dist/scripts/seed.js --yes --stress
```

Seeding deletes all existing data first. It refuses without `--yes`, and refuses a database holding users outside `@example.com` unless `--force` is also given. Add `--with-super-admin` to create `superadmin@example.com` with a random password, printed once.

### Empty the application tables

```bash
docker exec allowealth-app bun /app/dist/scripts/empty.js --yes
```

Like seeding, it needs `--yes`, plus `--force` when the database holds real users.

This truncates the app's workspace/transaction/budget tables. It does **not** clear the Better Auth `user` and `session` tables, so existing admin accounts can still sign in; the installer flow at `/installer` does not reappear. Use the full reset below if you need a true factory state.

### Reset the database completely

To drop the on-disk SQLite file and start over (installer flow returns, all users wiped), stop the app, delete the volume, then restart so the entrypoint reapplies migrations:

```bash
docker compose -f docker/docker-compose.prod.yml down
docker volume rm allowealth-data
docker compose -f docker/docker-compose.prod.yml up -d
```

## Health check and shutdown

The image checks `GET /api/ready`. It answers `200` when the server can read its database and every migration of the release is applied, and `503` otherwise. It needs no sign-in, returns no details and does not look at Redis: restarting the app does not bring Redis back.

| Setting        | Value | Why                                                                                                    |
| -------------- | ----- | ------------------------------------------------------------------------------------------------------ |
| Start interval | 1 s   | A new container counts as healthy about a second after it starts to answer                             |
| Start period   | 120 s | Failed checks do not count while a large database is backed up and migrated                            |
| Interval       | 30 s  | Same as before                                                                                         |
| Timeout        | 10 s  | One save can wait up to 5 s for the database write lock, and the server answers nothing else meanwhile |
| Retries        | 5     | A server that is stuck for about three minutes counts as unhealthy; a shorter write lock does not      |

Docker Engine 25 or newer uses the start interval. Older versions check every 30 seconds from the start.

On `docker stop` the server refuses new connections, finishes open requests for up to 8 seconds, closes the database and exits with code 0. A stop during startup ends the backup or migration, leaves the database as it was before that step, and also exits with code 0. An unfinished copy is removed by the first start more than 10 minutes later. Keep the stop grace period at Docker's default of 10 seconds or higher. Use 30 seconds if other programs write to the database for long stretches, because each save that waits for the write lock can delay the shutdown by up to 5 seconds.

## Troubleshooting

### Container exits immediately

A migration or the backup before it failed, or a required environment variable is missing. Check the logs:

```bash
docker compose -f docker/docker-compose.prod.yml logs app
```

To run migrations manually:

```bash
docker exec allowealth-app bun run src/db/migrate.ts
```

If the container has exited, restart it first:

```bash
docker compose -f docker/docker-compose.prod.yml up -d
```

### App unreachable on port 3000

Verify the container is running:

```bash
docker compose -f docker/docker-compose.prod.yml ps
docker compose -f docker/docker-compose.prod.yml logs app
```

If the container is healthy but unreachable, remember the port is bound to `127.0.0.1`: it answers on the host itself, not from other machines. Then check your firewall rules and reverse proxy configuration.

## Build from source

If you need to run a fork, modify the runtime, or air-gap the deployment, use `docker/docker-compose.yml` instead of the prod file. This compose file builds the image locally from the working tree:

```bash
git clone https://github.com/ivankristianto/allowealth.git
cd allowealth
git checkout vX.Y.Z   # optional: pin to a release tag

bun run docker:start  # creates .env, generates secrets, exits

# Edit .env, then start the stack (builds the image locally)
bun run docker:start
```

Updates require rebuilding:

```bash
git fetch --tags
git checkout vX.Y.Z
docker compose -f docker/docker-compose.yml up -d --build
```

The two compose files share volume names (`allowealth-data`, `redis-data`), so you can switch between them without losing data.

## Next steps

- Review [Getting Started](/getting-started/) for first-run workflows and demo account credentials
- Follow [Setup and Deployment](/developers/setup-and-deployment/) for self-hosted deployment details
- Use [Deployment Guide](/admins/deployment-guide/) for rollout and rollback checks
- Keep [Commands Reference](/reference/commands/) nearby for CLI syntax
- Review [Database Management](/developers/database-management/) before planning backups
