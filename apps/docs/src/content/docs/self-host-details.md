---
title: 'Self-host: details'
description: Settings, reverse proxy, older versions, demo data, health check and building the image yourself.
audience:
  - admin
  - developer
---

For the person who runs the server. [Self-host](/self-host/) has the steps to start, back up, update and restore. Run every command from the `allowealth` folder.

## Settings

These settings are in `.env`. After a change, run the `up -d` command again. You must fill in these:

| Setting                     | What it is                                                      |
| --------------------------- | --------------------------------------------------------------- |
| `PUBLIC_URL`                | The address people open, such as `https://finances.example.com` |
| `BETTER_AUTH_SECRET`        | Protects sign-ins and two-step codes                            |
| `EMAIL_ENCRYPTION_KEY`      | Base64 32-byte key for encrypted secrets                        |
| `INSTALLER_SECRET`          | The setup page asks for it before it creates the admin          |
| `GOOGLE_CLIENT_ID`          | Google OAuth client ID                                          |
| `GOOGLE_CLIENT_SECRET`      | Google OAuth client secret                                      |
| `PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile site key                                   |
| `TURNSTILE_SECRET_KEY`      | Cloudflare Turnstile secret key                                 |

These are optional:

| Setting            | Default                 | Description                                      |
| ------------------ | ----------------------- | ------------------------------------------------ |
| `DATABASE_URL`     | `/data/allowealth.db`   | SQLite path inside container                     |
| `SIGNUP_MODE`      | `invite_only`           | `invite_only` or `public` registration           |
| `EMAIL_MODE`       | `console`               | `real` sends email. `console` is for development |
| `CACHE_DRIVER`     | `redis`                 | `redis`, `memory`, or `upstash`                  |
| `REDIS_PASSWORD`   | `changeme`              | Redis password (internal Docker network)         |
| `PUBLIC_SITE_URL`  | `https://allowealth.io` | Marketing site URL                               |
| `CLIENT_IP_HEADER` | unset                   | Proxy header with the client IP (see below)      |

See `docker/.env.example` for email provider and cache configuration options, and [Self-host: event log](/self-host-events/) for sending events to a log service.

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
Only set `CLIENT_IP_HEADER` when Allowealth is reachable **exclusively** through that proxy. The proxy overwrites the header. Somebody who can connect to the app port directly can send any value and get around the limits. The compose files bind the port to `127.0.0.1` for this reason. If you change that binding to reach the app from another host, either:

- firewall the port so only the proxy can reach it (for Cloudflare, allow only [Cloudflare's IP ranges](https://www.cloudflare.com/ips/)), or
- use a Cloudflare Tunnel, which needs no published port at all.
  :::

To check the setting, sign in and open **Settings → Sign-in & security → Your devices**. If your session shows the proxy's address instead of your own IP, `CLIENT_IP_HEADER` is missing or wrong.

## Go back to the version before

An update can change the database. The app then first saves a copy beside it, named `allowealth.db.pre-migration-<date>-<time>`, and checks it. If that fails, it stops and changes nothing. The five newest copies are kept.

To go back, put the copy in place and start the version you ran before. **Changes made after the copy are lost.**

First stop everything and find the copy:

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml stop
docker run --rm -v allowealth-data:/data busybox ls /data
```

Then put it in place. Use the date and time from the list, and your own version:

```bash
docker run --rm -v allowealth-data:/data -v redis-data:/cache busybox sh -c '
  set -e
  cd /data
  backup=pre-migration-YYYYMMDD-HHMMSS
  test -f "allowealth.db.$backup"
  rm -f allowealth.db-wal allowealth.db-shm /cache/dump.rdb
  cp "allowealth.db.$backup" allowealth.db
  if [ -f "allowealth.db-wal.$backup" ]; then cp "allowealth.db-wal.$backup" allowealth.db-wal; fi
  chown 1000:1000 allowealth.db*
'

APP_IMAGE_TAG=vX.Y.Z docker compose --env-file .env -f docker/docker-compose.prod.yml up -d
```

To stay on that version, see the next section. Otherwise the next update starts the new one again, which changes the database again.

Keep enough free space on the disk for one more copy of the database. An update without database changes makes no copy. Copies from v0.62.0 and earlier can have a `-wal` file beside them, and the commands restore it too.

## Stay on one version

Normally an update takes the newest version. To stay on one, add a line to `.env` with a version from the [list of images](https://github.com/ivankristianto/allowealth/pkgs/container/allowealth):

```dotenv
APP_IMAGE_TAG=v1.0.0
```

Then run the two [update](/self-host/#updates) commands. To follow the newest version again, remove the line.

For one time only, write `APP_IMAGE_TAG=v1.0.0` in front of both update commands.

## Upgrade from before 1.0.0

From v0.77.0 or newer you need no other step. Every older published version can go straight to 1.0.0 too: all migrations are still there and run in order when the container starts. Make your own [backup](/self-host/#backup) first, then look for your version here.

### v0.27.1 or older: move your data first

The compose file you used then kept the data in a volume with the folder name in front, such as `allowealth_allowealth-data`. The current file uses `allowealth-data`. Without this step the app starts **empty**, and the backup command copies the empty volume. Your data is still in the old volume, so leave that one alone.

```bash
# 1. In the old folder: stop the old app
docker compose stop

# 2. Find the old volume
docker volume ls | grep allowealth-data

# 3. Copy it, before the first start with the new compose file. Use the name from step 2
docker run --rm -v allowealth_allowealth-data:/from:ro -v allowealth-data:/to busybox \
  sh -c 'test -z "$(ls -A /to)" && cp -a /from/. /to/ && chown -R 1000:1000 /to && ls /to'
```

Step 3 lists the copied files. If it prints nothing, the new volume already holds something. Stop and look at it before you copy. In `.env`, `ALLOWEALTH_VERSION` is now called `APP_IMAGE_TAG`.

### Other versions

| If you run       | What to do or expect                                                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v0.30.2 or older | Behind a reverse proxy, set `CLIENT_IP_HEADER` before you update. Without it, all users share one sign-in limit. See [Client IPs behind a proxy](#client-ips-behind-a-proxy).                                                                     |
| v0.30.2 or older | Cloudflare Workers and D1 no longer work. Use Docker.                                                                                                                                                                                             |
| v0.31.0 or older | AI assistants that signed in through OAuth stop working, and the image cannot register them again. Create an [app password](/end-users/connect-an-ai-agent/) for each assistant. The ChatGPT website cannot use one, so it can no longer connect. |
| v0.33.0 or older | Download the compose file again. The new one accepts connections from the same machine only, so your reverse proxy has to run there. The old one leaves port 3000 open to the network.                                                            |
| v0.33.0 or older | "Today" and "this month" follow the timezone of the workspace. Check it under **Settings → Workspace**.                                                                                                                                           |
| v0.58.0 or older | Card balances are calculated again from the last balance you typed and the card's transactions. Check them after the update.                                                                                                                      |
| v0.60.0 or older | Accounts with time deposit terms become time deposits. v0.60.0 cannot show them, so going back that far needs your backup.                                                                                                                        |
| v0.73.1 or older | Save the offline copy on each phone again.                                                                                                                                                                                                        |
| v0.76.0 or older | Open card bills can become smaller, because earlier payments now count. Balances do not change. `GET /api/transactions/export` answers 400 to a parameter it does not know.                                                                       |

Only if you went back to v0.61.0 from a newer version and edited a currency exchange there: delete that exchange and enter it again.

With Redis, a list that was already out of date can stay so for up to an hour after the update. Redis has to be a single server, not a cluster.

To go back to v0.77.0 or newer, start that version again. To go back further, put back the copy the container made. See [Go back to the version before](#go-back-to-the-version-before).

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

This empties the workspaces, transactions and budgets. It does **not** remove the accounts people sign in with, so the setup page does not come back. To start from zero, use the full reset below.

### Reset the database completely

**This deletes all your data and every account.** Make a [backup](/self-host/#backup) first. The setup page then opens again.

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml down
docker volume rm allowealth-data redis-data
docker compose --env-file .env -f docker/docker-compose.prod.yml up -d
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

On `docker stop` the server refuses new connections, finishes open requests for up to 8 seconds, closes the database and exits with code 0. With [events](/self-host-events/) on, sending the last events can add up to 1 second. A stop during startup ends the backup or migration, leaves the database as it was before that step, and also exits with code 0. An unfinished copy is removed by the first start more than 10 minutes later. Keep the stop grace period at Docker's default of 10 seconds or higher. Use 30 seconds if other programs write to the database for a long time. Each save that waits for them can delay the stop by up to 5 seconds.

## Build from source

If you need to run a fork, modify the runtime, or air-gap the deployment, use `docker/docker-compose.yml` instead of the prod file. This compose file builds the image locally from the working tree:

```bash
git clone https://github.com/ivankristianto/allowealth.git
cd allowealth
git checkout vX.Y.Z   # optional: pin to a release tag

bun run docker:start  # creates .env, generates secrets, exits

# Edit .env, then build and start
docker compose --env-file .env -f docker/docker-compose.yml up -d --build
```

Updates require rebuilding:

```bash
git fetch --tags
git checkout vX.Y.Z
docker compose --env-file .env -f docker/docker-compose.yml up -d --build
```

The two compose files share volume names (`allowealth-data`, `redis-data`), so you can switch between them without losing data.
