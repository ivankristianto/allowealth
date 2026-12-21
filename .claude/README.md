# Project instruction map

- [Root instructions](../AGENTS.md) own shared rules. Root `CLAUDE.md` and `GEMINI.md` are relative symlinks to that file.
- [Project reference](CLAUDE.md) maps architecture decisions and repository conventions.
- [Workflow](rules/workflow.md) links the full local verification procedure and records PR readiness requirements.
- [Domain rules](rules/) without `paths` apply throughout the project. Claude Code loads rules with `paths` when working with matching files. When a client does not load these rules automatically, read the matching rule files before editing. [Claude Code rule discovery](https://code.claude.com/docs/en/memory#organize-rules-with-clauderules)
- [Docs](../apps/docs/AGENTS.md) and [marketing](../apps/site/AGENTS.md) each have their own scope instructions. The root instructions require both reads when a task touches both sites.
- [Skills](skills/) are available to clients that discover that directory or follow the `.agents/skills` symlink. Skill discovery and file-scope rule loading are separate.
- [Project notes](memory/MEMORY.md) are versioned guidance available by reference. Claude Code stores its private auto memory separately. [Claude Code auto memory](https://code.claude.com/docs/en/memory#storage-location)

[MIGRATION.md](MIGRATION.md) and [PERFORMANCE_RULES_ADDED.md](PERFORMANCE_RULES_ADDED.md) record earlier changes. Use the current rules above for implementation.
