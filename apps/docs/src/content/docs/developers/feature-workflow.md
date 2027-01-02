---
title: Feature workflow
description: Where things live in the repository, and the order of work for a change.
draft: false
head: []
audience:
  - developer
---

## Where things live

- `src/pages/`: Astro routes and server-rendered page entries
- `src/components/`: reusable UI building blocks
- `src/services/`: framework-agnostic business logic
- `src/pages/api/`: HTTP API endpoints
- `src/cli/`: `aw` command definitions
- `src/db/`: schema, [SQLite migrations](/developers/database-migrations/), connection, seed scripts
- `apps/docs/`: Starlight user/developer docs site
- `docs/architecture/`: ADRs and deeper architecture decisions

## Request flow

```text
Browser/Client
  -> Astro page route (src/pages)
  -> Service layer (src/services)
  -> DB abstraction (src/db)
  -> Response (HTML/JSON)
```

For operational automations, the flow can enter through CLI first:

```text
CLI (src/cli)
  -> Service layer (src/services)
  -> DB abstraction (src/db)
```

## Design principle

Keep business rules in services so UI, API, and CLI stay consistent and easier to test.

## Implementation order

Use this sequence:

1. **UI** (`src/pages`, `src/components`) with realistic mock or seeded data
2. **Service** (`src/services`) for business logic
3. **API** (`src/pages/api`) for transport
4. **CLI** (`src/cli`) when operational access is needed
5. **Seeder** (`src/db`) if new setup/test data is required

:::tip[💡 Tip]
UI-first catches requirement mismatches early and reduces backend churn.
:::

## Typical feature loop

1. Add/adjust tests for expected behavior.
2. Implement minimal code to satisfy tests.
3. Run local validation commands.
4. Confirm related docs are updated.
5. Open PR with clear scope and verification notes.

## Required validations

```bash
bun run lint:fix
bun run stylelint:fix
bun run format:fix
bun run typecheck
bun run build
```

Run targeted tests for your affected area, then run broader suites if risk is high.

## Documentation updates you should not skip

- Update docs content in `apps/docs/src/content/docs/` for user-visible behavior changes.
- Update command docs in `COMMANDS.md` when scripts change.
- Update OpenAPI artifacts when API response/contract changes.

Use [API overview](/reference/api-overview/) and [Commands](/reference/commands/) while implementing.
