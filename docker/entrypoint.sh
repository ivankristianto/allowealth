#!/bin/sh
set -e

# Pre-migration backup: protect against failed migrations
# Keep the WAL with the database copy. https://sqlite.org/wal.html#the_wal_file
# SHM is a rebuildable index. https://sqlite.org/walformat.html#the_wal_index_or_shm_file
DB_PATH="${DATABASE_URL:-/data/allowealth.db}"
if [ -f "$DB_PATH" ]; then
  BACKUP_SUFFIX="pre-migration-$(date +%Y%m%d-%H%M%S)"
  echo "Creating pre-migration backup: ${DB_PATH}.${BACKUP_SUFFIX}"

  # Copy main database and WAL files atomically
  cp "$DB_PATH" "${DB_PATH}.${BACKUP_SUFFIX}"
  [ -f "${DB_PATH}-wal" ] && cp "${DB_PATH}-wal" "${DB_PATH}-wal.${BACKUP_SUFFIX}"
  [ -f "${DB_PATH}-shm" ] && cp "${DB_PATH}-shm" "${DB_PATH}-shm.${BACKUP_SUFFIX}"

  # Keep only the 5 most recent pre-migration backups to avoid disk bloat
  for suffix in "" "-wal" "-shm"; do
    files=$(ls -t "${DB_PATH}${suffix}.pre-migration-"* 2>/dev/null | tail -n +6)
    if [ -n "$files" ]; then
      echo "$files" | while read -r f; do rm -f "$f"; done
    fi
  done
fi

echo "Running database migrations..."
bun run src/db/migrate.ts

echo "Starting Allowealth..."
exec bun ./dist/server/entry.mjs
