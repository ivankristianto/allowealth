# Project Notes

Use the [verify skill](../skills/verify/SKILL.md) for local checks, the [database rules](../rules/backend/database.md) for SQLite migrations, and the [deployment rules](../rules/backend/deployment.md) for SSR and static hosting.

## Styling

- No component library. Every token lives in `src/styles/tokens.css`: colours in `@theme` (`bg-surface`, `text-ink`, `border-edge`, `text-on-accent`), dark values under `[data-theme='dark']`. `DESIGN.md` sections 7 and 8 list the tokens and the retired names they replace
- Shared primitives (`button`, `card`, `badge`, `alert`, `input`/`select`/`textarea`, `table`, `link`, `menu`, `modal`, `popover-panel`) are owned CSS in `src/styles/components.css`, inside `@layer components` so call-site utilities win. Only used variants exist
- `tests/architecture/design-token-names.test.ts` fails on a retired name; `bun run aw design-tokens migrate <globs>` rewrites them
- Category colours are stored in the database and API as legacy class-name keys (`CATEGORY_COLORS`). Render them through `categoryColorClasses()` in `src/lib/category-colors.ts`; never use the stored value as a class
- Overlays are native: `<dialog>` + `showModal()` (`data-backdrop-close` for backdrop clicks), menus use `popovertarget` + `.popover-panel` (placed by `src/lib/ui/popover.client.ts`)
- Gotcha: a component class that sets `display` (e.g. `.menu`) beats the UA `display:none` on a closed popover; `.popover-panel:not(:popover-open)` re-hides it
- Gotcha: a utility added next to call-site utilities on the same property is a sort-order lottery (`inline-block` + `hidden`); move one to a wrapper

## Performance and validation

See the [performance targets](../rules/performance.md#performance-targets) and [API validation rules](../rules/backend/api.md). For library migrations, use the [migration skill](../skills/refactor-and-migration/SKILL.md).

## Auth

- **Better Auth is the canonical auth layer** — use `src/lib/auth/server.ts`, `src/lib/auth/client.ts`, `src/lib/auth/types.ts`, and `src/db/schema/sqlite/better-auth.ts`
- **Do not document or add Lucia-era routes** — `/api/auth/login`, `/api/auth/signup`, `/api/auth/google/*`, and `/api/auth/mfa/*` are deprecated
- **Current auth surface** — Better Auth is mounted at `src/pages/api/auth/[...all].ts`; app-owned email verification remains at `/api/auth/verify-email`
- **Passkeys** — Use `@better-auth/passkey` plugin. Local testing works on `localhost` without HTTPS; other domains require HTTPS or a tunnel
- **Auth methods** — Email/password, Google OAuth, 2FA/TOTP, and Passkeys (WebAuthn) all via Better Auth plugins
