#!/bin/sh
set -e

bun ./dist/scripts/prepare-database.js

echo "Starting Allowealth..."
exec bun /docker-serve.ts
