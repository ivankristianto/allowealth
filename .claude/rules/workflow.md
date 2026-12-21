# Workflow & Quality Gates

## Session behavior

- When issue creation is authorized, file it in GitHub. Check existing behavior and search for an open duplicate before filing. Linear receives synced GitHub issues.
- Before implementation, write a plan tied to the requested outcome. Resolve missing requirements that affect the implementation or its acceptance checks.
- Update `COMMANDS.md` when adding or modifying a package script or CLI command.
- Obtain approval before reverting changes you did not make.

## Verification and PR readiness

Before a commit, follow the [verify skill](../skills/verify/SKILL.md) and record the check result. The staged Husky hook runs lint-staged fixes, conditionally runs typecheck, and runs the parallel tests. CI runs its own check-only gates. A successful hook or session stop does not establish that the full local check passed.

When a PR is opened or inherited, and after every change to its head, immediately arrange an independent review of the actual diff, including context rot. Record the reviewed SHA, findings, and verdict on the private tracking item. Obtain authorization before posting review material externally. Before any authorized public post, confirm the target repository's visibility and screen the text for confidential names, URLs, credentials, and machine paths. Resolve findings and confirm that the passing review SHA matches the current PR head before marking it ready. The opener owns readiness through that review.

For runtime and static hosting constraints, read the [deployment rules](backend/deployment.md). For API changes, read the [OpenAPI rules](backend/api.md).

## Debugging Process

- ✅ Trace bugs through full flow: DB → Service → API → Session → UI
- ✅ Stop and ask when blocked or unclear - don't guess, don't force through
- ✅ Report actual state, not agent claims - check VCS diff to verify changes
- ❌ Add unnecessary error handling for impossible scenarios
- ❌ Use backwards-compatibility hacks (delete unused code completely)
- ❌ Suppress warnings with `@ts-expect-error` or `eslint-disable`
- ❌ Remove `await` just because TypeScript says "no effect" (runtime differs)
- ❌ Fix multiple things at once - changes must be isolated
- ❌ **Wrap service code in silent catch blocks returning `[]`** - masks real errors, makes debugging impossible; surface or log actual errors

## Feature Completeness Checklist

- ✅ **Trace ALL consumers of a shared component before declaring done** - check every render path (SSR, API, Dashboard, etc.)
- ✅ **Fix tests before committing, never push with known failures**
- ✅ **Verify return types don't silently strip new fields** - explicit inline return types discard unlisted properties
- ✅ **Confirm user intent before implementing UI changes** - ask clarifying questions first
- ✅ **Update tests to match user intent, not broken implementation**
- ✅ **Verify feature requests against existing codebase before creating issues**
- ✅ **Confirm with user before deleting "dead" code** - endpoints may be used externally
- ❌ **Claim "done" without verifying all render paths**
- ❌ **Guess at fixes** - use systematic debugging immediately
- ❌ **Forget cross-session context** - if user asked to remove something prior, don't leave it
- ❌ **Delete tests without replacing coverage**
- ❌ **Assume endpoints are "dead" because grep finds no client references**
- ✅ **Clean up dead error handling after simplifying methods** - when removing functionality (e.g., balance mutation), also remove corresponding error handlers in API routes
- ✅ **Use `??` not `||` when 0 is a valid value** - `value || fallback` treats 0 as falsy; use `value ?? fallback` for budget limits, amounts, or any numeric field where 0 is meaningful

## CLI Conventions

For new commands, follow the [CLI rules](cli.md).

## Subprocess Patterns

- ✅ **Use `execFileSync` with argv array for subprocess calls** - avoids shell injection and special character issues in parameters
- ❌ **Use `execSync` with string interpolation** - `execSync(\`bun run ${script} ${param}\`)` breaks on shell metacharacters and is a command injection vector

## Delegated work

- After a worker returns or its connection fails, check the worktree diff, status, and recent commits for changes it left. Read the changes and run the applicable checks.
- Inspect the worker diff and the user's commit authorization before making any commit.
- When delegation is authorized, assign disjoint paths to simultaneous writers. Run the full verification after their changes are combined.
- When writing a custom environment parser, verify that quoted values are parsed without their surrounding quotes.

## Dependency Changes

- ✅ **Grep ALL file types when removing a dependency** - comments, docs, rules, and config files reference dependencies too
- Before browser testing in a worktree, confirm that the process started there owns the listener. Use the procedure in the verify skill.
