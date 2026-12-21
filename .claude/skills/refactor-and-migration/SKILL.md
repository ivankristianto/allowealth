---
name: refactor-and-migration
description: Use when migrating a library or dependency (e.g. Zod to Valibot), writing the PR description for a refactoring or migration PR, or redesigning/refactoring an Astro component. Covers which docs a library migration must update, how to verify bundle-size and tree-shaking claims empirically before writing them in a PR, and the explore-before-implement pattern for component redesigns.
---

# Refactoring & Migration Conventions

## Library Migration Documentation Checklist

When migrating a library, search the repository for the old library name. Update active references that describe the changed behavior, including rules, the project reference, and `docs/prd.md` where they name the affected library. Keep the rule in its owning file and link to it from summary pages. Preserve historical plans under `docs/superpowers/plans/` and older plans in Git history.

## PR Claims for Refactoring PRs

- For a change claimed to reduce the client bundle, compare the production bundle reports at the base and changed revisions. Identify the affected routes and inspect their built chunks for the changed module.
- For a change claimed to improve tree-shaking, inspect the installed package metadata and the emitted chunks before and after. Report the observed difference.
- Use the [verify skill](../verify/SKILL.md) for the project checks.

## Component Refactoring Pattern

When redesigning or refactoring components, follow systematic exploration before implementation.

**Pattern:**

1. Visit page in Chrome to see actual issue
2. Check reference implementations for similar patterns
3. Plan redesign with visual diagrams (ASCII art works)
4. Implement structural changes
5. Verify on both desktop and mobile

**Rules:**

- ✅ **See component in Chrome before refactoring** - visual issues aren't obvious from code
- ✅ **Check reference pages (transactions, accounts) for patterns** - consistent UI patterns
- ✅ **Plan with diagrams before implementing** - `BEFORE` / `AFTER` ASCII art clarifies changes
- ✅ **Verify mobile view after changes** - responsive stacking differs from desktop
- ❌ **Refactor components without seeing the current state** - may reintroduce bugs already fixed
