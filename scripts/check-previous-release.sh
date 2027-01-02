#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

image="ghcr.io/ivankristianto/allowealth:${1:-latest}"
work=$(mktemp -d /tmp/allowealth-previous.XXXXXXXX)
run_id=${work##*.}
databases=(upgraded new-data)

cleanup() {
  local status=$?
  for name in "${databases[@]}"; do
    if ((status != 0)); then
      printf '\n== Server log, %s database ==\n' "$name"
      docker logs "previous-$name-$run_id" 2>&1 | tail -n 40 || true
    fi
    docker rm -f "previous-$name-$run_id" >/dev/null 2>&1 || true
  done
  rm -rf -- "$work"
}
trap cleanup EXIT

previous() {
  docker run --platform linux/amd64 --user "$(id -u):$(id -g)" \
    -e NODE_ENV=development -e CACHE_DRIVER=memory -e EMAIL_MODE=console \
    -e BETTER_AUTH_SECRET=local-fixture-only-not-a-production-secret \
    -e HOST=0.0.0.0 -e TZ=UTC "$@"
}

migrate_to_this_checkout() {
  DATABASE_URL="$work/$1/allowealth.db" bun --no-env-file run src/db/migrate.ts
}

describe_schema() {
  bun e2e/previous-release/describe-schema.ts "$work/upgraded/allowealth.db" "$work/schema-$1.json"
}

prepare_upgraded() {
  previous --rm -v "$work/upgraded:/data" --entrypoint sh "$image" -c \
    'bun run src/db/migrate.ts && ALLOW_SEED=true bun dist/scripts/seed.js --yes --months=6'
  describe_schema before
  migrate_to_this_checkout upgraded
  describe_schema after
}

prepare_new_data() {
  migrate_to_this_checkout new-data
  DATABASE_URL="$work/new-data/allowealth.db" TZ=UTC \
    bun --no-env-file run src/db/seed/index.ts --yes --months=6
}

free_port() {
  bun -e 'const s = Bun.serve({ port: 0, fetch: () => new Response() }); console.log(s.port); s.stop();'
}

start_previous() {
  local name=$1 port
  port=$(free_port)
  previous -d --name "previous-$name-$run_id" -v "$work/$name:/data" \
    -e "PUBLIC_URL=http://localhost:$port" -p "127.0.0.1:$port:3000" "$image" >/dev/null || return 1
  curl -sS -o /dev/null --retry 60 --retry-delay 1 --retry-all-errors --max-time 10 \
    "http://localhost:$port/login" 2>"$work/$name.curl" ||
    { cat "$work/$name.curl" >&2; return 1; }
  echo "http://localhost:$port"
}

docker pull -q --platform linux/amd64 "$image"
PREVIOUS_RELEASE=$(docker image inspect "$image" \
  --format '{{index .Config.Labels "org.opencontainers.image.version"}}')
echo "Previous release: $PREVIOUS_RELEASE"
mkdir "$work/upgraded" "$work/new-data"

prepare_upgraded >"$work/upgraded.log" 2>&1 &
upgraded_pid=$!
prepare_new_data >"$work/new-data.log" 2>&1 &
new_data_pid=$!
wait "$upgraded_pid" || { cat "$work/upgraded.log"; exit 1; }
wait "$new_data_pid" || { cat "$work/new-data.log"; exit 1; }

UPGRADED_URL=$(start_previous upgraded)
NEW_DATA_URL=$(start_previous new-data)
UPGRADED_CONTAINER=previous-upgraded-$run_id
NEW_DATA_CONTAINER=previous-new-data-$run_id
SCHEMA_BEFORE=$work/schema-before.json
SCHEMA_AFTER=$work/schema-after.json
export PREVIOUS_RELEASE UPGRADED_URL NEW_DATA_URL UPGRADED_CONTAINER NEW_DATA_CONTAINER SCHEMA_BEFORE SCHEMA_AFTER

node_modules/.bin/playwright test --config=e2e/previous-release/playwright.config.ts
