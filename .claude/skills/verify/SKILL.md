---
name: verify
description: Verify each change through its normal entry point before committing. Start the app with seeded test data for changes to runtime behavior.
---

# Verify

1. Run `bash scripts/check.sh` from the repository root with Node 24 and the Bun version in `.bun-version`. Require exit 0. The checker uses scratch databases and can install dependencies and generate build output. Its lint, style, format, and Astro typecheck steps check tracked source without applying fixes. For a tooling change, use a disposable clone and exercise the actual command or hook.
2. For app changes, run these commands from a fresh clone on Linux or macOS with `lsof` available. Use a separate clone per concurrent run. Use only the seeded test data in the disposable SQLite database.

For browser flows, install headless Chromium first with `bunx playwright install --with-deps chromium` on Linux or `bunx playwright install chromium` on macOS. Before running the block below, insert the changed-flow commands after the `Accounts without session` check and before the closing parenthesis. Exercise the real CLI, HTTP endpoint, or browser UI, including a negative case that would catch the regression. Capture the command and output or a screenshot in the same block, while the server and fixture session are still available. Save any evidence files outside the disposable directory so cleanup preserves them.

```bash
(
  set -e
  command -v lsof >/dev/null || { echo 'Install lsof to verify listener ownership.' >&2; exit 1; }
  verify_dir=$(mktemp -d /tmp/allowealth-verify.XXXXXXXX)
  cleanup() {
    if [ -n "${app_pid:-}" ]; then
      if jobs -pr | grep -Fxq "$app_pid"; then
        kill "$app_pid" 2>/dev/null || true
      fi
      wait "$app_pid" 2>/dev/null || true
    fi
    rm -rf -- "$verify_dir"
  }
  trap cleanup EXIT

  port=$(node -e '
    const socket = require("node:net").createServer();
    socket.listen(0, "127.0.0.1", () => {
      console.log(socket.address().port);
      socket.close();
    });
  ')
  export BUN_OPTIONS=--no-env-file HUSKY=0
  export NODE_ENV=development CACHE_DRIVER=memory EMAIL_MODE=console
  export DATABASE_URL="$verify_dir/verify.db"
  export PUBLIC_URL="http://127.0.0.1:$port"
  export BETTER_AUTH_SECRET=local-fixture-only-not-a-production-secret
  bun install --frozen-lockfile
  bun run aw db migrate
  bun run aw db seed --yes
  ln -s "$PWD/node_modules" "$verify_dir/node_modules"
  bun run build --outDir "$verify_dir/dist"
  HOST=127.0.0.1 PORT="$port" bun "$verify_dir/dist/server/entry.mjs" > "$verify_dir/app.log" 2>&1 &
  app_pid=$!

  owns_listener() {
    lsof -nP -a -p "$app_pid" -iTCP@"127.0.0.1:$port" -sTCP:LISTEN -t >/dev/null 2>&1
  }
  for attempt in {1..30}; do
    if owns_listener; then
      break
    fi
    kill -0 "$app_pid" 2>/dev/null || break
    sleep 1
  done
  if ! owns_listener; then
    printf 'PID %s did not open 127.0.0.1:%s\n' "$app_pid" "$port" >&2
    cat "$verify_dir/app.log" >&2
    exit 1
  fi
  printf 'PID %s owns 127.0.0.1:%s\n' "$app_pid" "$port"

  require_status() {
    local expected=$1 label=$2 status
    shift 2
    owns_listener || { printf 'Lost the verification listener before %s\n' "$label" >&2; return 1; }
    status=$(curl -q --noproxy '*' --max-time 10 -sS -o /dev/null -w '%{http_code}' "$@") || return 1
    printf '%s %s\n' "$label" "$status"
    if [ "$status" != "$expected" ]; then
      printf 'Expected HTTP %s for %s\n' "$expected" "$label" >&2
      return 1
    fi
  }

  require_status 200 'Fixture sign-in' -c "$verify_dir/cookies" \
    -H "Origin: $PUBLIC_URL" -H 'Content-Type: application/json' \
    -d '{"email":"demo@example.com","password":"demo123456789"}' \
    "$PUBLIC_URL/api/auth/sign-in/email"
  require_status 200 'Accounts with session' -b "$verify_dir/cookies" "$PUBLIC_URL/api/accounts"
  require_status 401 'Accounts without session' "$PUBLIC_URL/api/accounts"
)
```

3. Record any failure already present on the base commit. Keep evidence that contains project data in a private Catatan canvas.
