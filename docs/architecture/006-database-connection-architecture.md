# Database Connection Architecture

> **ADR-006** | Created: 2026-02-04 | Updated: 2026-11-11

> **Superseded in part — 2026-10-24.** Cloudflare Workers and D1 support was
> removed from the project. The `bun:sqlite` driver is now the only database
> target: the D1 binding, D1 HTTP and D1 local drivers are deleted, and
> `DatabaseConfig` no longer carries an `isD1` field. The Workers-specific
> parts of the decision below are retained as historical record and no longer
> describe the codebase. Cloudflare **Pages** hosting for `apps/docs` and
> `apps/site` and Cloudflare **Turnstile** are unaffected.

> **Superseded in part, 2026-11-11.** The per-request reset is gone. The
> `database` middleware and `prepareForRequest()` are deleted, and the app keeps
> one SQLite connection for the life of the process. See
> [Connection lifetime](#connection-lifetime). The request lifecycle below is
> the historical Workers design.

## Overview

This document describes how Allowealth connects to the database across local development, Cloudflare Workers, and CLI workflows after removing PostgreSQL, Supabase, and Hyperdrive support.

## Decision

Allowealth now uses a single SQLite-compatible schema everywhere:

- **Local development:** Bun SQLite via `bun:sqlite`
- **Production on Cloudflare Workers:** Cloudflare D1 via the `DB` binding
- **CLI access to D1:** Wrangler-backed local D1 or remote D1 HTTP access

This removes dialect switching, connection pooling, and PostgreSQL-specific runtime branches.

## Why

The application runs in environments with different database access mechanisms:

- Bun can open a local SQLite file directly.
- Cloudflare Workers access D1 through a binding on each request.
- CLI commands sometimes need local D1 state and sometimes need remote D1 access.

Using one SQLite-compatible schema across all of them keeps runtime behavior consistent and cuts maintenance overhead.

## Runtime Model

### Local development

Local development uses `bun:sqlite` with Drizzle ORM.

- Database file: `db/.dev.db`
- SQLite WAL mode enabled
- SQLite PRAGMA tuning applied at startup
- No external database service required

### Cloudflare Workers production

Production uses Cloudflare D1.

- The `runtimeEnv` middleware reads the `DB` binding from the Worker request context.
- The middleware sets `D1_ENABLED=true` and stores the D1 binding for the current request.
- The database layer creates a D1-backed Drizzle instance when the binding is present.

### CLI access

The CLI supports three database targets:

- `sqlite` for the local Bun SQLite file
- `d1` for remote Cloudflare D1 access
- `d1-local` for Wrangler-managed local D1 state

## Key Files

- `src/db/config.ts` — returns SQLite/D1-only database config
- `src/db/index.ts` — lazy database creation and shared schema access
- `src/db/drivers/bun.ts` — Bun SQLite driver
- `src/db/drivers/d1.ts` — Cloudflare D1 binding support
- `src/db/drivers/d1-http.ts` — remote D1 CLI access
- `src/db/drivers/d1-local.ts` — local D1 CLI access
- `src/middleware/runtime-env.ts` — injects runtime env and D1 binding

## Configuration

### DatabaseConfig

```ts
interface DatabaseConfig {
  dialect: 'sqlite';
  url: string;
  isD1: boolean;
}
```

Rules:

- `D1_ENABLED=true` means D1 is active.
- D1 does not use a URL, so `url` is an empty string in D1 mode.
- Otherwise the app uses `DATABASE_URL` or falls back to `db/.dev.db`.

## Request Lifecycle

### Middleware order

```ts
export const onRequest = sequence(
  runtimeEnv,
  database,
  perfDebug,
  securityHeaders,
  authentication,
  csrf,
  routeGuard
);
```

### Per-request behavior

In Workers, runtime bindings are request-scoped. The database layer must reset cached state before request work begins.

Flow:

1. `runtimeEnv` reads the Worker runtime env.
2. If `runtime.env.DB` exists, it stores the D1 binding and sets `D1_ENABLED=true`.
3. `database` calls `prepareForRequest()`.
4. The first DB access lazily creates the correct Drizzle instance for the active environment.
5. The request finishes and middleware clears the stored D1 binding.

## Connection lifetime

`getDb()` opens one `bun:sqlite` connection on first use and keeps it for the life of the process. The exported `db` is a Proxy over `getDb()`, so modules that import it at load time never open the file early.

- Opening a connection per request held two file descriptors per open until GC, threw away the 64 MB page cache, and let concurrent requests swap handles under each other.
- `PRAGMA busy_timeout = 5000` runs first, so a server write that overlaps a CLI write waits up to five seconds instead of failing with `SQLITE_BUSY`.
- Connection state such as `PRAGMA foreign_keys` now persists across requests. Runtime code must not change it on the shared handle.
- `resetDb()` closes the handle, and the next access reopens `DATABASE_URL`. Only tests that switch database files call it.
- In the container, `docker/serve.ts` starts the server. On `SIGTERM` or `SIGINT` it stops accepting connections, waits up to 8 seconds for open requests, gives the event stream up to 1 second to send its last events, and exits 0. Bun closes the SQLite connection on exit, which checkpoints the WAL. A signal during the backup or migration stops that step and exits 0; SQLite rolls an unfinished migration back.

## Transactions

`runTransaction()` wraps Drizzle's bun-sqlite `transaction()`, which is synchronous. The callback must be synchronous too: use `.run()`, `.get()`, `.all()` and `.sync()` on the query builders, with no `await`.

Why:

- With an async callback, Drizzle commits when the callback reaches its first `await`. Every later statement autocommits on its own, so a throw rolls nothing back.
- The signature makes a Promise-returning callback a type error.
- Do reads that must come first, cache invalidation, audit logging and email outside the transaction, before or after it.
- Do not wrap a manual `BEGIN`/`COMMIT` around awaits. The connection is shared, so other requests' writes would join the open transaction.

## Environment Resolution

Database configuration is resolved in this order:

1. test overrides via `setTestEnv()`
2. runtime env via `setRuntimeEnv()`
3. process env
4. import-time env
5. fallback to `db/.dev.db`

## Operational Notes

### Local development

```bash
bun run db:generate
bun run db:migrate
```

### Cloudflare D1 deployment

```bash
wrangler d1 create allowealth-db
for f in drizzle/sqlite/*.sql; do
  wrangler d1 execute allowealth-db --remote --file="$f"
done
bun run deploy:cloudflare
```

## Consequences

Benefits:

- one schema directory
- one migration directory
- fewer runtime branches
- less auth, service, and CLI complexity

Trade-offs:

- PostgreSQL-only features are no longer available
- production and local environments now share SQLite-compatible constraints

## Related

- `004-database-schema.md` — schema structure
- `007-database-migrations.md` — migration workflow
- `src/db/index.ts` — runtime database entry point
