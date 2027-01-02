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
- `openssl` on the host, to generate secrets. Most Linux distributions and macOS have it
- [Google and Turnstile keys](#google-and-turnstile-keys) for your domain

The `bun run docker:start` helper additionally needs Bun and Node. If your host only has Docker (typical for a Dokploy VPS), use the **Manual setup** subsection below to generate secrets with `openssl` only.

## Recommended: pre-built image

Allowealth publishes a container image for 64-bit Intel and AMD servers (`linux/amd64`) to GitHub Container Registry on every release: [`ghcr.io/ivankristianto/allowealth:latest`](https://github.com/ivankristianto/allowealth/pkgs/container/allowealth). The repository ships a production Compose file (`docker/docker-compose.prod.yml`) that consumes this image, so you do not need to build anything locally.

If you would rather build the image from source, see [Build from source](#build-from-source) below.

## Quick start

Run every command on this page from the `allowealth` folder. `--env-file .env` matters: without it, Compose ignores your `PUBLIC_URL`, `REDIS_PASSWORD` and `APP_IMAGE_TAG`.

```bash
# 1. Clone the repository (any commit on main; the image is versioned separately)
git clone https://github.com/ivankristianto/allowealth.git
cd allowealth

# 2. First run: create .env and generate secrets (exits after setup)
bun run docker:start

# 3. Edit .env: PUBLIC_URL, REDIS_PASSWORD and the Google and Turnstile keys.
#    To invite people, also fill in the email settings.

# 4. Pull the latest published image and start the stack
docker compose --env-file .env -f docker/docker-compose.prod.yml pull
docker compose --env-file .env -f docker/docker-compose.prod.yml up -d
```

`bun run docker:start` is only used the first time to scaffold `.env` and generate `BETTER_AUTH_SECRET`, `EMAIL_ENCRYPTION_KEY`, and `INSTALLER_SECRET`. After secrets are in place you run `docker compose` directly against the prod file. When setup creates a new `.env`, it also writes the optional legacy `COOKIE_SIGNING_SECRET` entry. Better Auth signs cookies with `BETTER_AUTH_SECRET`.

The app runs at `http://localhost:3000` by default.

### Manual setup (no Bun required)

Use this on a server that has only Docker.

```bash
# 1. Get the compose file and the settings template
mkdir -p allowealth/docker && cd allowealth
curl -fsSL -o docker/docker-compose.prod.yml \
  https://raw.githubusercontent.com/ivankristianto/allowealth/main/docker/docker-compose.prod.yml
curl -fsSL -o .env \
  https://raw.githubusercontent.com/ivankristianto/allowealth/main/docker/.env.example

# 2. Fill in the three secrets
sed -i.bak \
  -e "s#^BETTER_AUTH_SECRET=.*#BETTER_AUTH_SECRET=$(openssl rand -base64 48)#" \
  -e "s#^EMAIL_ENCRYPTION_KEY=.*#EMAIL_ENCRYPTION_KEY=$(openssl rand -base64 32)#" \
  -e "s#^INSTALLER_SECRET=.*#INSTALLER_SECRET=$(openssl rand -hex 24)#" \
  .env && rm .env.bak

# 3. Edit .env: PUBLIC_URL, REDIS_PASSWORD and the Google and Turnstile keys.
#    To invite people, also fill in the email settings.

# 4. Start
docker compose --env-file .env -f docker/docker-compose.prod.yml pull
docker compose --env-file .env -f docker/docker-compose.prod.yml up -d
```

Keep `docker-compose.prod.yml` in the `docker` folder and `.env` one level above it, because the compose file looks for `../.env`. Run every command from the `allowealth` folder.

The setup page asks for the `INSTALLER_SECRET`. Read it with `grep INSTALLER_SECRET .env`.

### Google and Turnstile keys

The app does not start in production without all four keys, also if nobody signs in with Google.

- **Google:** create an OAuth client of the type "Web application" ([Google's steps](https://developers.google.com/identity/protocols/oauth2/web-server)). As the redirect address, enter your `PUBLIC_URL` followed by `/api/auth/callback/google`, for example `https://finances.example.com/api/auth/callback/google`. Copy the client ID and secret to `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
- **Turnstile:** add a widget for your domain in Cloudflare ([Cloudflare's steps](https://developers.cloudflare.com/turnstile/get-started/)). Copy the site key and secret key to `PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`. To try the app on your own computer first, Cloudflare has [test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/).

### Email

The template has `EMAIL_MODE=console`. On a production server that sends nothing, and the link is not in the log either. The log only says that the email failed. You can still set up the first admin and work alone, but invitations and password resets do not work until you set up email.

To send email, set `EMAIL_MODE=real`, `EMAIL_PROVIDER` (`resend` or `sendgrid`), `EMAIL_API_KEY` and `EMAIL_SENDER_ADDRESS`.

## First-run setup

When the app starts with an empty database, the installer guides you through creating the first workspace and admin account.

1. Open your `PUBLIC_URL` (e.g., `http://localhost:3000`)
2. The app redirects to `/installer`. Fill in:
   - Workspace name
   - Admin full name, email, and password
   - Installer secret, the `INSTALLER_SECRET` from `.env`. The form calls it optional, but a production server refuses to continue without it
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
| `INSTALLER_SECRET`          | Yes      | The setup page asks for it before it creates the admin     |
| `GOOGLE_CLIENT_ID`          | Yes      | Google OAuth client ID                                     |
| `GOOGLE_CLIENT_SECRET`      | Yes      | Google OAuth client secret                                 |
| `PUBLIC_TURNSTILE_SITE_KEY` | Yes      | Cloudflare Turnstile site key                              |
| `TURNSTILE_SECRET_KEY`      | Yes      | Cloudflare Turnstile secret key                            |

Optional variables:

| Variable           | Default                 | Description                                      |
| ------------------ | ----------------------- | ------------------------------------------------ |
| `DATABASE_URL`     | `/data/allowealth.db`   | SQLite path inside container                     |
| `SIGNUP_MODE`      | `invite_only`           | `invite_only` or `public` registration           |
| `EMAIL_MODE`       | `console`               | `real` sends email. `console` is for development |
| `CACHE_DRIVER`     | `redis`                 | `redis`, `memory`, or `upstash`                  |
| `REDIS_PASSWORD`   | `changeme`              | Redis password (internal Docker network)         |
| `PUBLIC_SITE_URL`  | `https://allowealth.io` | Marketing site URL                               |
| `CLIENT_IP_HEADER` | unset                   | Proxy header with the client IP (see below)      |

See `docker/.env.example` for email provider and cache configuration options, and [Operational events](#operational-events-opentelemetry) for sending events to a log service.

## Volume persistence

SQLite lives at `/data/allowealth.db` inside the container, backed by a named Docker volume (`allowealth-data`). The volume persists across container restarts and image updates.

### Backup

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml stop app
docker run --rm \
  -v allowealth-data:/data \
  -v "$(pwd)":/backup \
  busybox sh -c 'tar czf /backup/allowealth-backup-$(date +%Y%m%d).tar.gz -C / data'
docker compose --env-file .env -f docker/docker-compose.prod.yml start app
```

Stop the app before backing up. SQLite uses WAL mode, so live backups can miss recent changes.

### Restore

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml stop app
docker run --rm \
  -v allowealth-data:/data \
  -v "$(pwd)":/backup \
  busybox tar xzf /backup/allowealth-backup-YYYYMMDD.tar.gz -C /
docker compose --env-file .env -f docker/docker-compose.prod.yml start app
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

To check the setting, sign in and open **Settings → Sign-in & security → Your devices**. If your session shows the proxy's address instead of your own IP, `CLIENT_IP_HEADER` is missing or wrong.

## Updates

The prod compose file tracks the `:latest` tag and has `pull_policy: always`, so an update is two commands:

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml pull
docker compose --env-file .env -f docker/docker-compose.prod.yml up -d
```

You need no `git checkout` or rebuild. Compose fetches the new image from GHCR and recreates the `app` container. Migrations run automatically when the container starts.

### Backups before an update

When an update has migrations to apply, the container first writes a copy of the database to `/data/allowealth.db.pre-migration-<date>-<time>` and checks it with `PRAGMA integrity_check`. The copy includes recent changes that are still in the WAL file, and it is safe while another container is using the database. If the copy or the check fails, the container stops without migrating. A start without pending migrations makes no copy.

The volume needs free space for one more copy of the database, plus room for the migration itself. The five newest copies are kept.

To go back to a copy, stop the app, put the copy in place and start the release you ran before the update. The new release would migrate the copy again.

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml stop app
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
APP_IMAGE_TAG=vX.Y.Z docker compose --env-file .env -f docker/docker-compose.prod.yml up -d
```

Changes made after the copy are lost. Copies from v0.62.0 and earlier can have `-wal` and `-shm` files beside them, and the commands above restore the `-wal` file too.

### Upgrading from a version before 1.0.0

From v0.77.0 or newer you need no other step. Every older published version can go straight to 1.0.0 too: all migrations are still there and run in order when the container starts. Make your own [backup](#backup) first, then look for your version here.

#### v0.27.1 or older: move your data first

The compose file you used then kept the data in a volume with the folder name in front, such as `allowealth_allowealth-data`. The current file uses `allowealth-data`. Without this step the app starts **empty**, and the backup command on this page copies the empty volume. Your data is still in the old volume, so leave that one alone.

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

#### Other versions

| If you run       | What to do or expect                                                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v0.30.2 or older | Behind a reverse proxy, set `CLIENT_IP_HEADER` before you update. Without it, all users share one sign-in limit. See [Client IPs behind a proxy](#client-ips-behind-a-proxy).                                                                     |
| v0.30.2 or older | Cloudflare Workers and D1 no longer work. Use Docker.                                                                                                                                                                                             |
| v0.31.0 or older | AI assistants that signed in through OAuth stop working, and the image cannot register them again. Create an [app password](/end-users/connect-an-ai-agent/) for each assistant. The ChatGPT website cannot use one, so it can no longer connect. |
| v0.33.0 or older | Download the compose file again. The new one accepts connections from the same machine only, so your reverse proxy has to run there. The old one leaves port 3000 open to the network.                                                            |
| v0.33.0 or older | "Today" and "this month" follow the timezone of the workspace. Check it under **Settings > General**.                                                                                                                                             |
| v0.58.0 or older | Card balances are calculated again from the last balance you typed and the card's transactions. Check them after the update.                                                                                                                      |
| v0.60.0 or older | Accounts with time deposit terms become time deposits. v0.60.0 cannot show them, so going back that far needs your backup.                                                                                                                        |
| v0.73.1 or older | Save the offline copy on each phone again.                                                                                                                                                                                                        |
| v0.76.0 or older | Open card bills can become smaller, because earlier payments now count. Balances do not change. `GET /api/transactions/export` answers 400 to a parameter it does not know.                                                                       |

Only if you went back to v0.61.0 from a newer version and edited a currency exchange there: delete that exchange and enter it again.

With Redis, a list that was already out of date can stay so for up to an hour after the update. Redis has to be a single server, not a cluster.

To go back to v0.77.0 or newer, start that version again. To go back further, put back the copy the container made before it migrated. See [Backups before an update](#backups-before-an-update).

### Pinning a specific version

To pin to a known-good release instead of tracking `:latest`, set `APP_IMAGE_TAG`. How long it lasts depends on where you set it:

- **Per-invocation (not persisted)**: fine for one-off rollbacks. The next plain `docker compose pull` returns to `:latest`.

  ```bash
  APP_IMAGE_TAG=v1.0.0 docker compose --env-file .env -f docker/docker-compose.prod.yml pull
  APP_IMAGE_TAG=v1.0.0 docker compose --env-file .env -f docker/docker-compose.prod.yml up -d
  ```

- **Persistent via `.env`**: add `APP_IMAGE_TAG=v1.0.0` to the same `.env` file the app uses. With `--env-file .env`, Compose keeps using that tag until you change it.
- **Persistent via the compose file**: edit `docker/docker-compose.prod.yml` and replace `${APP_IMAGE_TAG:-latest}` with the version tag from the [container registry](https://github.com/ivankristianto/allowealth/pkgs/container/allowealth).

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
docker compose --env-file .env -f docker/docker-compose.prod.yml down
docker volume rm allowealth-data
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

On `docker stop` the server refuses new connections, finishes open requests for up to 8 seconds, closes the database and exits with code 0. With [operational events](#operational-events-opentelemetry) on, sending the last events can add up to 1 second. A stop during startup ends the backup or migration, leaves the database as it was before that step, and also exits with code 0. An unfinished copy is removed by the first start more than 10 minutes later. Keep the stop grace period at Docker's default of 10 seconds or higher. Use 30 seconds if other programs write to the database for long stretches, because each save that waits for the write lock can delay the shutdown by up to 5 seconds.

## Operational events (OpenTelemetry)

Allowealth can send events about how it is working to a log service that you choose: which requests failed or were slow, which saves were refused, and whether a transfer moved both balances. **This is off by default. Nothing is sent unless you set an endpoint.** The events go only to that endpoint, never to the Allowealth project.

Any service that accepts [OpenTelemetry logs over HTTP](https://opentelemetry.io/docs/specs/otlp/#otlphttp) as JSON works. It was tested with a local [OpenObserve](https://openobserve.ai/docs/ingestion/logs/otlp/) v1.3.0.

| Variable                                                        | Purpose                                                                                                       |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `OTEL_EXPORTER_OTLP_ENDPOINT`                                   | Base URL of the service. Allowealth adds `/v1/logs`                                                           |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`                              | Full URL for logs, used as it is. Wins over the variable above                                                |
| `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_EXPORTER_OTLP_LOGS_HEADERS` | `name=value` pairs with commas between them, for example the key. Percent-encode the values: a space is `%20` |
| `OTEL_RESOURCE_ATTRIBUTES`                                      | Labels for every event, for example `deployment.environment.name=production`                                  |
| `OTEL_SERVICE_NAME`                                             | Service name, `allowealth` by default                                                                         |
| `OTEL_SDK_DISABLED`                                             | `true` turns the events off and keeps the other settings                                                      |

Example for OpenObserve:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://openobserve:5080/api/default
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Basic%20<base64 of name:token>,stream-name=allowealth
OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=production
```

Restart the container after a change. To turn the events off, remove the endpoint and restart.

### What is sent

| Event                 | When                                                                                        | Fields                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `http.request`        | Every page or API request that reaches the app, except `/api/ready` and static files        | Status, duration, and whether the answer was a page, part of a page or API data                                      |
| `operation.completed` | A transaction or transfer was created, edited or deleted, or an account balance was updated | Operation, kind of record (transaction, transfer or account), IDs of up to 20 changed records, and the effects below |
| `operation.refused`   | One of those, an agent tool call, a Google sign-in or a request with a token was refused    | Operation, status, reason code and the names of the invalid fields, never their values                               |
| `operation.failed`    | The app caught an unexpected error                                                          | Operation, error ID and error details                                                                                |
| `app.log`             | The app logged another warning or error                                                     | The part of the app, the place in the code and error details                                                         |
| `app.lifecycle`       | The database check at startup ended, or the server started or stopped                       | Phase, outcome, duration and, after a failure, error details                                                         |
| `events.dropped`      | Earlier events could not be sent                                                            | How many                                                                                                             |

- **Every event** has a time, a severity, the service name, the app version, the environment name (`NODE_ENV` unless you set `deployment.environment.name`), your labels, and who acted: a signed-in user, an app password, a connected app, nobody signed in, or the system.
- **Events from a request** also have the request ID, the HTTP method, the route pattern such as `/accounts/[id]`, the workspace ID and the user ID. For app passwords and connected apps they have the token's ID and the first 40 characters of its name.
- **Agent tool calls** through `/api/mcp` have the name of the tool, or `unknown` for a name that Allowealth does not have. Tools that save use the same operation as the API, such as `transaction.create`. All other tools use `mcp.call`, and a successful read has no event of its own. A refused tool call has no status, because the HTTP answer is still 200: look at the reason code. The arguments are never sent.
- **Google sign-ins that fail** have the operation `sign_in.google`, or `sign_in.connect_google` for connecting Google in Settings, and a reason code from a fixed list, such as `ACCESS_DENIED` or `STATE_MISMATCH`. Any other reason is sent as `UNKNOWN_ERROR`.
- **Error details** are the error type, the type of the error that caused it, the error code, and up to 15 places in the code with function names. The error message is never sent.
- **Effects** say what changed: `transaction_created`, `transaction_updated`, `transaction_deleted`, `balance_updated`, `retry_reused` (a repeated save returned the first one), `rows_changed` and `rows_failed` for bulk changes, and for a transfer `source_balance_moved`, `destination_balance_moved`, `source_already_counted` and `destination_already_counted`.

For a saved, edited or repeated transfer, `source_balance_moved: true` means that the transfer counts in the balance of the account the money left. For a deleted one, it means that the balance was put back. `source_already_counted: true` means that the balance was recorded on or after the transfer date, so the transfer did not change it. Bulk changes report only the counts, not the balances.

Email addresses, IP addresses, links with `://` or `?`, and strings of 20 or more characters without a space are removed from token names. The rest of what you typed there is sent, so keep private details out of token names.

Allowealth never sends amounts, balances, account or category names, descriptions, notes, search text, email addresses, IP addresses, passwords, tokens, cookies, request or response bodies, full URLs or query strings. Errors that the sign-in library or the web framework handles itself appear only in the server log, apart from the reason code of a failed Google sign-in.

### When the log service is down

Events wait in memory and are sent every 2 seconds. Requests never wait for them. At most 2,000 events wait; after that the oldest are dropped and counted. Allowealth tries a batch up to five times, then drops it and writes at most one warning every 10 minutes to its own log. The key is never written to the log.

### Request IDs

Every page and API response from the app has an `X-Request-Id` header, with events on or off. `/api/ready`, static files and requests that are rejected before they reach the app, such as malformed URLs, do not have one. The same ID is in the server log as `request_id`, so you can find the log lines for a failed request. A caller that sends a valid [`traceparent`](https://www.w3.org/TR/trace-context/#traceparent-header) header gets its own trace ID back.

## Troubleshooting

### Container exits immediately

A migration or the backup before it failed, or a required environment variable is missing. Check the logs:

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml logs app
```

To run migrations manually:

```bash
docker exec allowealth-app bun run src/db/migrate.ts
```

If the container has exited, restart it first:

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml up -d
```

### App unreachable on port 3000

Verify the container is running:

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml ps
docker compose --env-file .env -f docker/docker-compose.prod.yml logs app
```

If the container is healthy but unreachable, remember the port is bound to `127.0.0.1`: it answers on the host itself, not from other machines. Then check your firewall rules and reverse proxy configuration.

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

## Next steps

- Follow [Your first 15 minutes](/end-users/onboarding/) after you sign in
- Follow [Setup and Deployment](/developers/setup-and-deployment/) for self-hosted deployment details
- Use [Deployment Guide](/admins/deployment-guide/) for rollout and rollback checks
- Keep [Commands Reference](/reference/commands/) nearby for CLI syntax
- Review [Database Management](/developers/database-management/) before planning backups
