#!/bin/sh
set -e

bun ./dist/scripts/prepare-database.js

echo "Starting Allowealth..."
exec bun ./dist/server/entry.mjs
