#!/usr/bin/env bash

set -u
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." || exit 1

scratch=$(mktemp -d /tmp/allowealth-check.XXXXXXXX) || exit 1
trap 'rm -rf -- "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

# The test preload migrates its own SQLite database for each Bun worker.
export TEST_DATABASE_URL="$scratch/allowealth.test.db"
export DATABASE_URL="$scratch/allowealth.build.db"
export CACHE_DRIVER=memory EMAIL_MODE=console HUSKY=0
export BUN_OPTIONS="${BUN_OPTIONS:+$BUN_OPTIONS }--no-env-file"

failures=()
run() {
  local name=$1 started=$SECONDS
  shift
  printf '\n== %s ==\n' "$name"
  if "$@"; then
    printf 'PASS %s (%ss)\n' "$name" "$((SECONDS - started))"
  else
    printf 'FAIL %s (%ss)\n' "$name" "$((SECONDS - started))"
    failures+=("$name")
  fi
}

started_at=$SECONDS
run 'Install app dependencies' bun install --frozen-lockfile
# One integration suite opens its own test database under db/.
run 'Prepare SQLite test directory' mkdir -p db
run 'Unit tests' bun run test
run 'Shared test state' bun test --randomize --only-failures --dots
# Static builds leave nested Astro declarations that root ESLint would scan on the next run.
run 'ESLint' bun run lint --ignore-pattern '**/.astro/**'
run 'Stylelint' bun run stylelint
run 'Prettier' bun run format
run 'Type check' bun run typecheck
run 'App build' bun run build
run 'Bundle budget' bun run scripts/analyze-bundle.ts

run 'Install docs dependencies' bun install --cwd apps/docs --frozen-lockfile
run 'Install landing dependencies' bun install --cwd apps/site --frozen-lockfile
run 'Docs type check' bun run docs:check
run 'Landing type check' bun run landing:check
run 'Docs build' bun run docs:build
run 'Landing build' bun run landing:build
run 'Built site checks' env CHECK_STATIC_BUILD=apps/docs,apps/site bun test \
  ./src/__tests__/architecture/static-site-headers.test.ts \
  ./tests/architecture/docs-migration-guide.test.ts

printf '\nCheck summary (%ss)\n' "$((SECONDS - started_at))"
if (("${#failures[@]}" > 0)); then
  printf 'Failed: %s\n' "${failures[@]}"
  exit 1
fi
echo 'All checks passed.'
