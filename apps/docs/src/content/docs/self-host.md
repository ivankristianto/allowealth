---
title: Self-host
description: Run Allowealth for your household with Docker. Start it, back it up, update it and restore it.
audience:
  - admin
---

Run Allowealth for your household on your own computer or server. You need Docker, about 30 minutes, and free keys from Cloudflare. With keys from Google, people can also sign in with Google.

- [Start it](#start)
- [Back it up](#backup)
- [Update it](#updates)
- [Restore a backup](#restore)

To look around with demo data first, see [Run it on your computer](/getting-started/).

## Start

You need [Docker Engine 24 or newer](https://docs.docker.com/engine/install/) and [Docker Compose v2](https://docs.docker.com/compose/install/). Docker Desktop has both. The image is for computers with an Intel or AMD processor.

### 1. Get the files

```bash
mkdir -p allowealth/docker && cd allowealth
curl -fsSL -o docker/docker-compose.prod.yml \
  https://raw.githubusercontent.com/ivankristianto/allowealth/main/docker/docker-compose.prod.yml
curl -fsSL -o .env \
  https://raw.githubusercontent.com/ivankristianto/allowealth/main/docker/.env.example
```

Run every command on this page from this `allowealth` folder. The file `.env` holds your settings and secrets.

### 2. Make the secrets

```bash
sed -i.bak \
  -e "s#^BETTER_AUTH_SECRET=.*#BETTER_AUTH_SECRET=$(openssl rand -base64 48)#" \
  -e "s#^EMAIL_ENCRYPTION_KEY=.*#EMAIL_ENCRYPTION_KEY=$(openssl rand -base64 32)#" \
  -e "s#^INSTALLER_SECRET=.*#INSTALLER_SECRET=$(openssl rand -hex 24)#" \
  .env && rm .env.bak
```

### 3. Fill in the settings

Open `.env` in a text editor and change:

- `PUBLIC_URL`: the address people will open, such as `https://money.example.com`. On your own computer, use `http://localhost:3000`.
- `REDIS_PASSWORD`: a password of letters and numbers. Redis is a helper that runs next to the app.
- The four [Google and Turnstile keys](#google-and-turnstile-keys). Without them the app starts, but nobody can sign in.

### 4. Start the app

On a Mac with an Apple chip, first run `export DOCKER_DEFAULT_PLATFORM=linux/amd64`. Do this in every new terminal window, also for an update.

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml pull
docker compose --env-file .env -f docker/docker-compose.prod.yml up -d
```

Wait a minute, then open your address.

### 5. Create the first account

The setup page asks for a name for your household, your name, your email, a password and the installer secret. This command shows the secret:

```bash
sed -n 's/^INSTALLER_SECRET=//p' .env
```

Then sign in. The setup page does not come back.

### Google and Turnstile keys

**Turnstile** keeps robots away from the sign-in page. Add a widget for your domain at Cloudflare ([steps](https://developers.cloudflare.com/turnstile/get-started/)). Copy the two keys to `PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`.

On your own computer you can use Cloudflare's [test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/). Do not use them on a server that others can reach.

**Google** is for signing in with a Google account. Create an OAuth client of the type "Web application" ([steps](https://developers.google.com/identity/protocols/oauth2/web-server)). As the redirect address, enter your `PUBLIC_URL` followed by `/api/auth/callback/google`. Copy the client ID and secret to `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

You do not want Google? Type any word in both. People then sign in with email and password, and the Google button does not work.

### Email

Without email, the app cannot send invitations or links for a new password. To set it up, make an account at Resend or SendGrid and change these in `.env`. Remove the `#` at the start of a line to turn it on:

- `EMAIL_MODE=real`
- `EMAIL_PROVIDER=resend` or `EMAIL_PROVIDER=sendgrid`
- `EMAIL_API_KEY` and `EMAIL_SENDER_ADDRESS`

Then run the `up -d` command of step 4 again.

### After setup

1. Turn on two-step verification in **Settings → Sign-in & security**.
2. Set up [email](#email), then invite your family in **Settings → Members**. Without email, nobody receives the link.
3. Make a [backup](#backup) and keep it somewhere else.
4. To use an AI agent, make an [app password](/end-users/connect-an-ai-agent/). The **Connected apps** buttons do not work on a server that runs only the Docker image.

### Open it from other devices

The app answers only on the computer it runs on. To reach it from your phone, put a web server with HTTPS in front of it. See [Reverse proxy](/self-host-details/#reverse-proxy).

## Backup

A backup is two files: the archive below and your `.env`. Keep both somewhere other than this server.

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml stop app
docker run --rm \
  -v allowealth-data:/data \
  -v "$(pwd)":/backup \
  busybox sh -c 'tar czf /backup/allowealth-backup-$(date +%Y%m%d).tar.gz -C / data'
docker compose --env-file .env -f docker/docker-compose.prod.yml start app
```

The app is off for a few seconds. The archive is in the `allowealth` folder, with the date in its name. A second backup on the same day replaces the first. Check what is in it:

```bash
tar tzf allowealth-backup-YYYYMMDD.tar.gz
```

The list must have `data/allowealth.db`. That file is all your data.

**Why `.env` too?** It holds the secret that protects the two-step codes. With a new secret, people who use two-step verification cannot sign in with their codes.

## Updates

Make a [backup](#backup) first. Then run:

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml pull
docker compose --env-file .env -f docker/docker-compose.prod.yml up -d
```

Your data stays. When a new version changes the database, it saves a copy first. [What's new](/changelog/) says what changed.

### Upgrading from a version before 1.0.0

From v0.77.0 or newer, the two commands above are enough. Older versions can need one more step. Make a backup, then find your version in [Upgrade from before 1.0.0](/self-host-details/#upgrade-from-before-100).

### Backups before an update

The copy that the app saves stays on the server. To use it, see [Go back to the version before](/self-host-details/#go-back-to-the-version-before).

## Restore

This puts back the data of your backup. **Everything you added after that backup is lost.**

Replace `YYYYMMDD` with the date in the name of your archive.

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml stop
docker run --rm -v allowealth-data:/data -v redis-data:/cache -v "$(pwd)":/backup busybox sh -c '
  set -e
  backup=/backup/allowealth-backup-YYYYMMDD.tar.gz
  tar tzf "$backup" data/allowealth.db
  rm -f /data/allowealth.db-wal /data/allowealth.db-shm /cache/dump.rdb
  tar xzf "$backup" -C /
'
docker compose --env-file .env -f docker/docker-compose.prod.yml start
```

It shows `data/allowealth.db` when the archive is good. If you see an error instead, nothing was changed. Check the file name and try again.

Everyone signs in again. Then check your accounts and your last transactions.

Do not leave out the `rm` line. It removes two things that would mix newer data into your backup: changes the old database had not finished writing, and lists that Redis remembers.

### On a new server

1. Do [step 1](#1-get-the-files) of Start.
2. Put your saved `.env` in the `allowealth` folder, in place of the new one.
3. Do [step 4](#4-start-the-app). The setup page opens. Leave it.
4. Put the archive in the `allowealth` folder and run the restore commands above.

## If something looks wrong

### The app does not start

This shows its last messages:

```bash
docker compose --env-file .env -f docker/docker-compose.prod.yml logs app
```

### Nobody can sign in

Check the four [Google and Turnstile keys](#google-and-turnstile-keys) in `.env`. Then run the `up -d` command again.

### The address does not open

On the computer itself, open `http://localhost:3000`. Does it work there? Then look at your [reverse proxy](/self-host-details/#reverse-proxy).

## More for the person who runs it

- [Self-host: details](/self-host-details/) has every setting, HTTPS, the health check, demo data and building the image yourself.
- [Self-host: event log](/self-host-events/) is about the events below.

### Operational events (OpenTelemetry)

The app can send events about errors and slow pages to a log service that you choose. This is off by default. [What is sent](/self-host-events/#what-is-sent) lists every field.
