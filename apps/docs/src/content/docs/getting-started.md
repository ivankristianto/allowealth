---
title: Run it on your computer
description: Start Allowealth on your own computer with demo data.
draft: false
head: []
sidebar:
  label: Run it on your computer
  order: 1
audience:
  - user
  - admin
  - developer
---

For developers, and for anyone who wants to look around with demo data first. To keep real data, use [Self-host](/self-host/).

## Prerequisites

- Bun 1.x
- Git

### For Docker option

- [Docker Engine 24+](https://docs.docker.com/engine/install/)
- [Docker Compose v2](https://docs.docker.com/compose/install/)

## Option 1: Local Development

### Step 1: Bootstrap the project

```bash
git clone https://github.com/ivankristianto/allowealth.git
cd allowealth
cp .env.example .env
./scripts/setup.sh
```

This script installs dependencies, creates the database schema, and seeds demo data.

### Step 2: Start the dev server

```bash
bun run dev
```

Open the URL shown in your terminal (usually `http://localhost:4321`).

### Step 3: Sign in

Use the demo account:

- **Email:** `demo@example.com`
- **Password:** `demo123456789`

### Step 4: Complete a workflow

1. Open **Dashboard**
2. Create a transaction
3. Open **Budget** and check the updated totals
4. Open **Reports** and verify the transaction appears

Your local environment is ready.

## Option 2: Docker (Alternative)

Use Docker if you prefer a containerized setup or want to test production-like deployment locally.

### Start the Docker stack

```bash
bun run docker:start
```

On first run, this command:

1. Creates `.env` from `docker/.env.example`
2. Generates required secrets automatically
3. Exits so you can edit `.env` with your OAuth and Turnstile credentials

After editing `.env`, run the command again to start the containers.

### Seed demo data

```bash
bun run docker:seed -- --yes --force
```

This wipes the app's Docker database and seeds sample transactions ([what the seeder adds](https://github.com/ivankristianto/allowealth#seeded-data)). Without `--yes` it refuses. Without `--force` it refuses the live `allowealth-data` volume.

### Stop the Docker stack

```bash
bun run docker:stop
```

See [Self-Host](/self-host/) for full Docker deployment details, including environment variables, backups, and reverse proxy configuration.

## Next steps

- Read [Core Concepts](/core-concepts/) to understand workspaces and roles
- Follow [Your first 15 minutes](/end-users/onboarding/) to learn the app
- See [Developer Setup](/developers/setup-and-deployment/) for contribution guidelines
