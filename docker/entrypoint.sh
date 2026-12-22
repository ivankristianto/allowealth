#!/bin/sh
set -e

trap 'kill "$!" 2>/dev/null || true; wait; exit 0' TERM INT

bun ./dist/scripts/prepare-database.js &
wait "$!"

echo "Starting Allowealth..."
exec bun /docker-serve.ts
