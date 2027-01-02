# Allowealth Agent Instructions

Read the [project reference](.claude/CLAUDE.md), [workflow](.claude/rules/workflow.md), and the [domain rules](.claude/rules/) whose scope matches the work. The [instruction map](.claude/README.md) describes rule discovery. For changes under `apps/docs/` or `apps/site/`, read the corresponding [docs instructions](apps/docs/AGENTS.md) or [marketing instructions](apps/site/AGENTS.md) before editing.

## Comments and standing instructions

- Every added or modified prose comment, including prose attached to a directive, docblocks, JSDoc, and docstrings, must contain a direct, verified external HTTP(S) link supporting its stated constraint. Docblocks may span at most four physical lines. Preserve executable directives, required notices, and runtime help.
- Fix causes within project control or report the blocker and affected path. Keep TODOs, workaround excuses, and repeated narration out of comments and documentation. For an external workaround, record a verified upstream source and an observable condition for removing it.
- Add standing rules for recurring constraints. State the trigger, required action, and passing result. Update the owning rule in place, reference the canonical check once, and keep task status, incident logs, and model anecdotes out of standing instructions.
- Before handoff, review the actual diff for these requirements and guidance invalidated by the change. Fix in-scope violations and report the revision, path, and reason for unresolved findings.
