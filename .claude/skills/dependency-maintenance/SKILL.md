---
name: dependency-maintenance
description: Use when updating dependencies, bumping packages, running the routine dependency sweep, preparing a chore(deps) PR, or answering whether the project is out of date. Covers the in-range minor/patch sweep only — major-version upgrades are out of scope and get their own PR.
---

# Dependency Maintenance (Routine Sweep)

Routine sweep = move every dependency to the newest version **inside its existing semver range**, in one `chore(deps)` PR. Major bumps are deliberately deferred; they get dedicated PRs with their own migration testing.

## The Four Package Trees

This is not a workspace monorepo. There are **four independent trees, each with its own `bun.lock`**. A sweep that only runs at the root is an incomplete sweep.

| Tree        | Contents            | How to verify it                                                          |
| ----------- | ------------------- | ------------------------------------------------------------------------- |
| `.` (root)  | Main SSR app        | full gates, build, tests                                                  |
| `apps/docs` | Starlight docs site | `docs:check`, `docs:build`                                                |
| `apps/site` | Marketing site      | `landing:check`, `landing:build`                                          |
| `apps/mcp`  | MCP server          | **no `scripts` block** — verify with `bun install --frozen-lockfile` only |

Pass an absolute package directory to each command so it runs in the intended tree:

```bash
R=$(git rev-parse --show-toplevel)
for d in . apps/docs apps/site apps/mcp; do bun outdated --cwd "$R/$d"; done
```

- ✅ **Prefix every `--cwd` with `$R/`** — one form that works for `outdated`, `update` and `install` alike
- ✅ **Run every step in all four trees** — `.`, `apps/docs`, `apps/site`, `apps/mcp`
- ❌ **Say "three trees"** — `apps/mcp` is the one that gets forgotten, and it drifts the furthest because of it
- ❌ **Assume root `bun update` reaches the sub-apps** — it does not; they have separate lockfiles and drift independently

## Never Touch the Pinned Astro Packages

Some packages are pinned to exact versions **on purpose** (commit `15f91caf`). `bun update` correctly skips them. Leave them skipped.

**The pin is not uniform across trees — check before assuming:**

| Package                                  | root        | `apps/docs` / `apps/site`   |
| ---------------------------------------- | ----------- | --------------------------- |
| `astro`                                  | exact pin   | exact pin                   |
| `@astrojs/node`                          | exact pin   | not present                 |
| `@astrojs/check`, `@astrojs/ts-plugin`   | exact pin   | **caret — sweeps normally** |
| `@astrojs/sitemap`, `@astrojs/starlight` | not present | **caret — sweeps normally** |

- ✅ **Let the caret-ranged `@astrojs/*` packages in the sub-apps bump** — that is an ordinary in-range sweep, not a pin override
- ✅ **Leave every exact-pinned package at its current version** — they move together, in their own PR, never in a routine sweep
- ❌ **Hand-edit `package.json` to bump an exact-pinned package** — "it's only a patch" is how the pin gets defeated
- ❌ **Invent a target version for a pinned package** — if `bun outdated` shows `Update` == `Current`, there is no in-range release at all; a version you "expect" to exist (`astro 6.4.8`, `@astrojs/node 10.1.4`) is fabricated

## Read the Columns, Don't Guess Versions

`bun outdated` is the whole triage tool. Every version number you write must be copied from its output.

| Column    | Meaning             | Action                 |
| --------- | ------------------- | ---------------------- |
| `Current` | Installed now       | —                      |
| `Update`  | Newest **in-range** | This is the sweep      |
| `Latest`  | Newest published    | Deferred if ≠ `Update` |

- ✅ **Copy version numbers from `bun outdated`** — for the before table, the PR body, everything
- ❌ **Write a version number you did not read from tool output** — including "obvious" next patches

## Procedure

Run in all four trees at each step.

1. Check for overlapping work with `git branch -a | rg -i "dep|maint|upgrade"`. Report branches that touch the same dependencies.
2. Create `chore-deps-YYYY-MM-DD` from current `origin/main`.
3. Before changing packages, run the [verify skill](../verify/SKILL.md) and record its result and bundle report. Check the MCP lockfile in step 6 as well.
4. **Record `bun outdated`** per tree into the scratchpad. This table becomes the PR body.
5. Run `bun update --cwd "$R/$d"` in each tree within the declared ranges. [Bun update documentation](https://github.com/oven-sh/bun/blob/main/docs/pm/cli/update.mdx)
6. **Verify the lockfile ranges actually synced** — two checks, both must pass in each tree:
   - `bun install --frozen-lockfile --cwd "$R/$d"` exits 0, which catches resolution drift.
   - The range check below exits 0 when the workspace snapshot matches the manifest. The project's range drift in #386 was corrected by `5cdbc9e3`. [Bun's upstream workspace snapshot report](https://github.com/oven-sh/bun/issues/31748) documents related drift with self-referencing overrides.

   ```bash
   for d in . apps/docs apps/site apps/mcp; do
     bun -e '
       const dir = process.argv[1];
       const pkg = await Bun.file(`${dir}/package.json`).json();
       const lock = Bun.JSONC.parse(await Bun.file(`${dir}/bun.lock`).text()).workspaces[""];
       let stale = 0;
       for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"])
         for (const [name, range] of Object.entries(pkg[field] ?? {}))
           if (lock[field]?.[name] !== range) { stale++; console.log(`${dir}: ${name} package.json=${range} bun.lock=${lock[field]?.[name]}`); }
       if (stale) process.exit(1);
     ' "$R/$d" || exit 1
     echo "$d: ranges in sync"
   done
   ```

   If the range check reports a mismatch, run `bun install --cwd "$R/$d"` in that tree, confirm that resolved versions stayed at the intended sweep targets, and repeat both checks. Retire this reconciliation step when an in-range update with the supported Bun version passes both checks immediately in each tree.

7. **Read release notes for multi-minor jumps** — an in-range minor can still break. Prioritise `better-auth` (auth is the highest-risk surface; 1.6.23 → 1.7.4 is 1 minor but many releases), `drizzle-orm`, `tailwindcss` (visual), `wrangler` (deploy config).
8. Repeat the verification in step 3 and compare the analyzer report with the baseline. Check changed shared code for `bun:` imports.
9. Classify every source diff as described below.
10. If opening a PR is authorized, follow the [PR readiness rules](../../rules/workflow.md#verification-and-pr-readiness).

E2E runs in CI (`e2e-tests.yml`); do not run it locally for a sweep.

## Every `src/` Diff Must Be Explained

A `chore(deps)` PR that silently edits application code is unreviewable. #386 touched 8 source files — all of it Prettier 3.9 reformatting.

- ✅ **Classify each changed source file as formatter-reformat or real code change** — say which in the PR body
- To classify a change as formatting only, use the updated formatter on the base file in a disposable checkout and compare the output to the changed file. The project format check does not rewrite files.
- ❌ **Let an unexplained code change ride along in a deps PR** — split it into its own PR

## Deferred Majors

**Every row where `Latest` ≠ `Update` is deferred.** Derive the list from the `bun outdated` you just ran — do not copy a list from this file or from a previous PR, because it goes stale between windows.

- ✅ **List deferred majors with a reason in the PR body**
- ✅ **Track them in a GitHub issue** — `gh issue create`, never Linear (see `rules/workflow.md`)
- ❌ **Pull "just one easy major" into the sweep** — that is a different PR with different testing

## PR Format

Title: `chore(deps): update dependencies within semver range`

Body uses `.github/pull_request_template.md` with `chore` ticked, plus:

- **Bumped** — per tree, `name old → new`, copied from `bun outdated`
- **Deferred** — majors held back, with reasons
- **Source diffs** — each one classified
- **Verification** — which gates ran and their results, plus bundle before/after. Record the CI E2E result.

## Stop conditions

- About to write a version number not in tool output
- About to hand-edit a pinned `astro`/`@astrojs/*` version
- Listed only three package trees
- `bun install --frozen-lockfile` fails after the sweep
- The range check reports a `package.json` / `bun.lock` mismatch after the sweep
- A `src/` diff you cannot classify
- Reaching for `bun update --latest`
- Pulling "one easy major" in because it looked harmless
