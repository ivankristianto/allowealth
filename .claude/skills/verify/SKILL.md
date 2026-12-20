---
name: verify
description: Verify each change through its normal entry point before committing. Start the app with seeded test data for changes to runtime behavior.
---

# Verify

1. Run `bash scripts/check.sh` from the repository root with Node 24 and the Bun version in `.bun-version`. For a tooling change, use a disposable clone of the branch and exercise the actual command or hook.
2. For app changes, run these commands from a fresh clone on Linux or macOS. Use only the seeded test data in the disposable SQLite database.

```bash
(
  set -e
  verify_dir=$(mktemp -d /tmp/allowealth-verify.XXXXXXXX)
  trap 'if [ -n "${app_pid:-}" ]; then kill "$app_pid" 2>/dev/null || true; wait "$app_pid" 2>/dev/null || true; fi; rm -rf "$verify_dir"' EXIT
  export BUN_OPTIONS=--no-env-file HUSKY=0
  export NODE_ENV=development CACHE_DRIVER=memory EMAIL_MODE=console
  export DATABASE_URL="$verify_dir/verify.db"
  export PUBLIC_URL=http://127.0.0.1:4391
  export BETTER_AUTH_SECRET=local-fixture-only-not-a-production-secret
  bun install --frozen-lockfile
  bun run db:migrate
  bun run db:seed --yes
  bun run build
  HOST=127.0.0.1 PORT=4391 bun dist/server/entry.mjs > "$verify_dir/app.log" 2>&1 &
  app_pid=$!
  for attempt in {1..30}; do
    if curl -fsS "$PUBLIC_URL/login" > /dev/null 2>&1; then
      break
    fi
    kill -0 "$app_pid" 2>/dev/null || { cat "$verify_dir/app.log"; exit 1; }
    sleep 1
  done
  curl -fsS "$PUBLIC_URL/login" > /dev/null || { cat "$verify_dir/app.log"; exit 1; }

  curl -fsS -c "$verify_dir/cookies" -o /dev/null -w 'Fixture sign-in %{http_code}\n' \
    -H "Origin: $PUBLIC_URL" -H 'Content-Type: application/json' \
    -d '{"email":"demo@example.com","password":"demo123456789"}' \
    "$PUBLIC_URL/api/auth/sign-in/email"
  curl -fsS -b "$verify_dir/cookies" -o /dev/null -w 'Accounts with session %{http_code}\n' \
    "$PUBLIC_URL/api/accounts"
  status=$(curl -sS -o /dev/null -w '%{http_code}' "$PUBLIC_URL/api/accounts")
  printf 'Accounts without session %s\n' "$status"
  test "$status" = 401

  # Run the changed flow here while the server is running.
)
```

3. Exercise the changed flow through its real CLI, HTTP endpoint, or browser UI. Include a negative case that would catch the regression you care about. For browser flows, install headless Chromium with `bunx playwright install --with-deps chromium` on Linux or `bunx playwright install chromium` on macOS.
4. Capture the command and observed output or a screenshot of the changed flow. Record any failure already present on the base commit. Keep evidence that contains project data in a private Catatan canvas.
