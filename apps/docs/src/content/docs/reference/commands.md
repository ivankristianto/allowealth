---
title: Commands
description: Commands for development, testing and the aw command line.
draft: false
head: []
audience:
  - developer
---

Run these from the repository root. They need the source code: the Docker image does not have them.

## Development

```bash
bun run dev          # Start dev server
bun run build        # Build for production
bun run preview      # Preview production build

bun run docs:dev     # Start docs dev server
bun run docs:build   # Build docs
```

## Quality gates

Run before every commit:

```bash
bun run lint:fix
bun run stylelint:fix
bun run format:fix
bun run typecheck
```

## Database

```bash
bun run db:generate                  # Generate migration
bun run db:migrate                   # Apply migrations
bun run db:seed --yes                      # Wipe and seed demo data
bun run db:seed --yes --months=3           # Seed 3 months of data
bun run db:seed --yes --transactions=5000  # Add 5k extra transactions
bun run db:reset --yes                     # Reset and seed
```

## Testing

```bash
bun run test              # Unit tests
bun run test:watch        # Watch mode
bun run test:e2e          # E2E tests
bun run test:e2e:ui       # E2E with UI
```

## The `aw` command

```bash
bun run aw --help
bun run aw db --help
```

| Group                                 | What it does                                                                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `workspace`                           | `create`, `list`, `delete`, `invite` and `members`                                                                               |
| `db`                                  | `migrate`, `generate`, `studio`, `docs`, `seed`, `seed-oauth-clients`, `reset`, `empty`, `drop`, `backup`, `restore` and `prune` |
| `transactions`, `accounts`, `budgets` | `create`, `get`, `list`, `update` and `delete`                                                                                   |
| `categories`, `account-categories`    | Manage budget and account categories                                                                                             |
| `recurring`                           | `generate` the next payments of all active items                                                                                 |
| `admin`                               | `create-super-admin`, `generate-email-key` and `generate-auth-secret`                                                            |
| `demo`                                | `reset` to the demo data                                                                                                         |
| `mcp`                                 | `start` the MCP server                                                                                                           |

```bash
bun run aw workspace create --name "Name" --email admin@example.com
bun run aw workspace invite --workspace-id <id> --email <email>
bun run aw workspace members list --workspace-id <id>
```

Three groups have short names:

```bash
bun run aw tx  add|show|ls|edit|rm
bun run aw acc add|show|ls|edit|rm
bun run aw bdg set|show|ls|edit|rm
```

### Options

```bash
# Output for scripts
bun run aw transactions list --workspace-id <id> --json

# Skip the question before deleting
bun run aw tx rm --workspace-id <id> --id <id> --yes
```

- Commands that wipe a whole database need `--yes`. They also need `--force` when it holds users outside `@example.com`. See [Database management](/developers/database-management/#wipe-guard).
- `workspace delete` asks for `--force` instead of `--yes`.
- `--target sqlite` does nothing. Older scripts can still pass it.

:::caution[⚠️ Caution]
Do not run destructive commands (`db:empty`, forced deletes) against production without approval.
:::

See `COMMANDS.md` in the repository root for the full catalog.
