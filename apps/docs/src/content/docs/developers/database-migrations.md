---
title: Database migrations
description: Generate, review, and apply tracked SQLite migrations.
---

Drizzle reads the schema in `src/db/schema/sqlite/` and stores the migration history in `drizzle/sqlite/`. Run the commands below from the repository root.

## Generate and apply a migration

1. Edit the SQLite schema. Give new required columns a default that works for existing rows.
2. Run `bun run db:generate`. Inspect the generated SQL and confirm that it only changes the intended tables and columns.
3. Apply the migration to a disposable copy of a database on the previous schema. This exercises the upgrade with existing rows.

   ```bash
   printf 'Path to the disposable SQLite copy: '
   IFS= read -r db_copy &&
     test -f "$db_copy" &&
     DATABASE_URL="$db_copy" bun run db:migrate
   ```

4. Run `mktemp` to create an empty file, then enter its path when repeating step 3. This verifies that the full migration history applies. Check the affected app behavior with the migrated data.
5. Run `bun run test:previous-release` with Docker and Chrome available. It opens the main pages on the last published release, using a database that your migrations have already updated.
6. Commit the schema changes, generated SQL, and updates to the journal and snapshots in `drizzle/sqlite/meta/` together. Keep previously committed migrations intact.

If you revise the schema before sharing the migration, remove the SQL file, matching snapshot, and final `_journal.json` entry for your uncommitted migration. Run `bun run db:generate` again and repeat the upgrade check on a fresh copy of the previous database.

The migrator records applied migrations in `__drizzle_migrations`. Use `bun run db:migrate` to keep this record in sync with the schema. The startup guard rejects a populated schema without migration records, which can happen after running `drizzle-kit push`.

## Keep the previous release working

A release can add tables, optional columns and indexes. Removing, renaming or tightening something, or storing a value the last published release cannot read, has to wait at least one release. The [compatibility rule](https://github.com/ivankristianto/allowealth/blob/main/.claude/rules/backend/database.md#compatibility-with-the-previous-release) has the conditions and explains how an exception is recorded.

## Migrate a deployed database

Confirm that `DATABASE_URL` points to the SQLite file on the persistent volume. Verify a fresh backup and test the upgrade on an isolated copy before rollout. The production container applies pending migrations at startup, after a [checked backup](/self-host-details/#go-back-to-the-version-before). If you manage migrations separately, apply them using the release you are deploying and the database path for that environment.

Follow the [Deployment guide](/admins/deployment-guide/) for startup and rollback checks. See [Database management](/developers/database-management/#backup) for backup and restore commands.
