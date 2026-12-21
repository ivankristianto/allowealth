---
paths:
  - 'src/cli/**/*.ts'
---

# CLI Conventions

- Add application commands under `src/cli/commands/` and register them as `aw` subcommands in `src/cli/index.ts`. Keep `scripts/check.sh` as the bootstrap exception for the Stop hook before dependencies are installed.
- ✅ **Use `src/cli/lib/exec.ts` for shell-out commands** — wraps `execFileSync` with clean error handling
- ✅ **Use lazy `await import()` inside `run()` for logic commands** — avoids loading DB/services at CLI startup
