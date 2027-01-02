/* eslint-disable no-console -- CLI output is intentional */
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { defineCommand } from 'citty';
import { legacyTargetArgs } from '../lib/common-args';
import type { SqliteBackup } from '../lib/db-backup';
import { DEFAULT_SEED, DEFAULT_SEED_MONTHS } from '@/db/seed/lib/run';
import { exec } from '../lib/exec';
import { toWipeFlags, wipeArgs, wipeFlagArgv } from '../lib/wipe-args';

const DEFAULT_BACKUP_DIR = 'backups';

function timestampForFile(date = new Date()): string {
  return date.toISOString().replace(/[:]/g, '-').replace(/\..+$/, '');
}

function printBackupList(backups: SqliteBackup[]): void {
  if (backups.length === 0) {
    console.log('No backups found.');
    return;
  }

  console.log('\nAvailable backups:');
  for (const backup of backups.slice(0, 10)) {
    console.log(
      `- ${backup.name} (${(backup.size / 1024).toFixed(1)} KiB, ${new Date(backup.mtime).toISOString()})`
    );
  }
}

async function backupToPath(dbPath: string, outputPath: string): Promise<void> {
  const { backupDatabase } = await import('../lib/db-backup');
  console.log(`Backing up ${dbPath}`);
  backupDatabase(dbPath, outputPath);
  console.log(`✅ SQLite backup created: ${outputPath}`);
}

const superAdminArg = {
  type: 'boolean' as const,
  description: 'Also seed superadmin@example.com with a random password, printed once',
  default: false,
};

export default defineCommand({
  meta: { name: 'db', description: 'Database management commands' },
  subCommands: {
    migrate: defineCommand({
      meta: { name: 'migrate', description: 'Apply pending database migrations' },
      args: legacyTargetArgs,
      async run() {
        exec('bun', ['run', 'src/db/migrate.ts']);
      },
    }),
    generate: defineCommand({
      meta: { name: 'generate', description: 'Generate migration from schema changes' },
      run() {
        exec('drizzle-kit', ['generate']);
      },
    }),
    studio: defineCommand({
      meta: { name: 'studio', description: 'Open Drizzle Studio visual DB browser' },
      run() {
        exec('drizzle-kit', ['studio']);
      },
    }),
    docs: defineCommand({
      meta: {
        name: 'docs',
        description:
          'Generate the schema docs (docs/architecture/database-schema.html and database-schema.md)',
      },
      args: {
        out: {
          type: 'string',
          description: 'HTML output path (default: docs/architecture/database-schema.html)',
        },
        'markdown-out': {
          type: 'string',
          description: 'Markdown output path (default: docs/architecture/database-schema.md)',
        },
      },
      async run({ args }) {
        const { runSchemaDocCommand } = await import('../lib/schema-doc');
        runSchemaDocCommand({
          out: args.out as string | undefined,
          markdownOut: args['markdown-out'] as string | undefined,
        });
      },
    }),
    seed: defineCommand({
      meta: { name: 'seed', description: 'Wipe the database and seed demo data' },
      args: {
        ...legacyTargetArgs,
        ...wipeArgs,
        'with-super-admin': superAdminArg,
        months: {
          type: 'string',
          description: `Number of months to seed transactions for (default: ${DEFAULT_SEED_MONTHS})`,
        },
        anchor: {
          type: 'string',
          description: 'Date the data ends on, as YYYY-MM-DD (default: today in UTC)',
        },
        seed: {
          type: 'string',
          description: `Random seed for reproducible data (default: ${DEFAULT_SEED})`,
        },
        'hide-decimals': {
          type: 'string',
          description: 'Turn on hide decimals for these currencies, comma-separated (default: off)',
        },
        transactions: {
          type: 'string',
          description: 'Number of extra transactions to add (default: 0)',
          default: '0',
        },
        benchmark: {
          type: 'boolean',
          description: 'Legacy: Add ~10k benchmark transactions (equivalent to --months=12)',
          default: false,
        },
        stress: {
          type: 'boolean',
          description:
            'Legacy: Seed 5 years of family stress-test data (equivalent to --months=60)',
          default: false,
        },
      },
      async run({ args }) {
        const { resolveDatabasePath } = await import('@/db/wipe-guard');
        const dbPath = resolveDatabasePath();

        const seedArgs = ['run', 'src/db/seed/index.ts', ...wipeFlagArgv(toWipeFlags(args))];
        if (args['with-super-admin']) {
          seedArgs.push('--with-super-admin');
        }
        if (args.anchor) seedArgs.push(`--anchor=${args.anchor}`);
        if (args.seed) seedArgs.push(`--seed=${args.seed}`);
        if (args['hide-decimals']) seedArgs.push(`--hide-decimals=${args['hide-decimals']}`);
        if (args.benchmark) {
          seedArgs.push('--benchmark');
        } else if (args.stress) {
          seedArgs.push('--stress');
        } else {
          if (args.months) seedArgs.push(`--months=${args.months}`);
          if (args.transactions !== '0') {
            seedArgs.push(`--transactions=${args.transactions}`);
          }
        }
        exec('bun', seedArgs, { DATABASE_URL: dbPath });
      },
    }),
    'seed-oauth-clients': defineCommand({
      meta: {
        name: 'seed-oauth-clients',
        description: 'Upsert pre-registered MCP OAuth clients',
      },
      async run() {
        const { db, getActiveSchema } = await import('@/db');
        const { nanoid } = await import('nanoid');
        const { getSeededMcpOAuthClients } = await import('@/lib/mcp-oauth');

        const schema = getActiveSchema();
        const clients = getSeededMcpOAuthClients();

        for (const client of clients) {
          const now = new Date();
          // Better Auth stores string[] fields as JSON text on SQLite.
          const row = {
            name: client.name,
            redirectUris: JSON.stringify(client.redirectUris),
            tokenEndpointAuthMethod: client.tokenEndpointAuthMethod,
            grantTypes: JSON.stringify(client.grantTypes),
            responseTypes: JSON.stringify(client.responseTypes),
            applicationType: client.applicationType,
            requirePKCE: client.requirePKCE,
            disabled: false,
            updatedAt: now,
          };

          await db
            .insert(schema.oauthClient)
            .values({ id: nanoid(), clientId: client.clientId, createdAt: now, ...row })
            .onConflictDoUpdate({ target: schema.oauthClient.clientId, set: row });

          console.log(`  ✓  Upserted: ${client.name}`);
        }

        console.log('\n✅ OAuth clients seeded.\n');
      },
    }),
    reset: defineCommand({
      meta: {
        name: 'reset',
        description: 'Delete the DATABASE_URL SQLite file, apply migrations, and seed (dev only)',
      },
      args: {
        ...legacyTargetArgs,
        ...wipeArgs,
        'with-super-admin': superAdminArg,
      },
      async run({ args }) {
        const { enforceWipeGuard, resolveDatabasePath } = await import('@/db/wipe-guard');
        const { deleteSqliteDatabase } = await import('../lib/db-backup');

        const dbPath = resolveDatabasePath();
        enforceWipeGuard({ dbPath, action: 'delete and recreate', ...toWipeFlags(args) });

        deleteSqliteDatabase(dbPath);
        mkdirSync(dirname(dbPath), { recursive: true });
        const env = { DATABASE_URL: dbPath };
        exec('bun', ['run', 'src/db/migrate.ts'], env);
        const seedArgs = ['run', 'src/db/seed/index.ts', '--yes'];
        if (args['with-super-admin']) {
          seedArgs.push('--with-super-admin');
        }
        exec('bun', seedArgs, env);
      },
    }),
    empty: defineCommand({
      meta: {
        name: 'empty',
        description: 'Delete all rows; keep the schema and migration history',
      },
      args: {
        ...legacyTargetArgs,
        ...wipeArgs,
      },
      async run({ args }) {
        const { resolveDatabasePath } = await import('@/db/wipe-guard');
        exec('bun', ['run', 'src/db/empty.ts', ...wipeFlagArgv(toWipeFlags(args))], {
          DATABASE_URL: resolveDatabasePath(),
        });
      },
    }),
    drop: defineCommand({
      meta: {
        name: 'drop',
        description: '⚠️  DANGEROUS: Delete all tables and reset database',
      },
      args: {
        ...legacyTargetArgs,
        ...wipeArgs,
      },
      async run({ args }) {
        const { enforceWipeGuard, resolveDatabasePath } = await import('@/db/wipe-guard');
        const { deleteSqliteDatabase } = await import('../lib/db-backup');

        const dbPath = resolveDatabasePath();
        enforceWipeGuard({ dbPath, action: 'delete', ...toWipeFlags(args) });

        deleteSqliteDatabase(dbPath);
        console.log(`✅ SQLite database file deleted: ${dbPath}`);

        console.log('\n✅ Database dropped. Run "aw db migrate" to recreate schema.\n');
      },
    }),
    backup: defineCommand({
      meta: { name: 'backup', description: 'Create database backup' },
      args: {
        ...legacyTargetArgs,
        output: {
          type: 'string',
          description: 'Output backup path. Defaults to backups/sqlite-<timestamp>.db',
        },
      },
      async run({ args }) {
        const { resolveDatabasePath } = await import('@/db/wipe-guard');

        const { SQLITE_BACKUP_PREFIX } = await import('../lib/db-backup');
        const outputPath = resolve(
          (args.output as string | undefined) ??
            resolve(DEFAULT_BACKUP_DIR, `${SQLITE_BACKUP_PREFIX}${timestampForFile()}.db`)
        );

        await backupToPath(resolveDatabasePath(), outputPath);
      },
    }),
    restore: defineCommand({
      meta: { name: 'restore', description: 'Safely restore database from backup' },
      args: {
        ...legacyTargetArgs,
        source: {
          type: 'string',
          description: 'Backup source: local or cloud',
          default: 'local',
        },
        file: {
          type: 'string',
          description: 'Backup file path. Defaults to the newest SQLite backup in the source',
        },
        'backups-dir': {
          type: 'string',
          description: 'Directory for local backups',
          default: DEFAULT_BACKUP_DIR,
        },
        'cloud-dir': {
          type: 'string',
          description: 'Directory for cloud backups mirror',
          default: 'backups/cloud',
        },
        'dry-run': {
          type: 'boolean',
          description: 'Preview the selected backup and its format',
          default: false,
        },
        'no-backup': {
          type: 'boolean',
          description: 'Skip automatic pre-restore backup',
          default: false,
        },
        ...wipeArgs,
      },
      async run({ args }) {
        const source = (args.source as string).toLowerCase();
        if (source !== 'local' && source !== 'cloud') {
          throw new Error(`Invalid --source "${source}". Allowed values: local, cloud`);
        }
        const sourceDir = resolve(
          source === 'cloud' ? (args['cloud-dir'] as string) : (args['backups-dir'] as string)
        );
        const {
          detectSchemaVersion,
          inferRestoreFormat,
          listSqliteBackups,
          restoreDatabase,
          SQLITE_BACKUP_PREFIX,
        } = await import('../lib/db-backup');
        let selectedFile = args.file ? resolve(args.file as string) : undefined;
        if (!selectedFile) {
          const backups = listSqliteBackups(sourceDir);
          printBackupList(backups);
          selectedFile = backups[0]?.path;
        }

        if (!selectedFile) {
          throw new Error(
            `No SQLite backup found. Provide --file or place ${SQLITE_BACKUP_PREFIX}* backups in ${sourceDir}`
          );
        }
        if (!existsSync(selectedFile)) {
          throw new Error(`Backup file not found: ${selectedFile}`);
        }

        const backupStats = statSync(selectedFile);
        if (backupStats.size === 0) {
          throw new Error('Backup file is empty.');
        }
        const format = inferRestoreFormat(selectedFile);

        const schemaVersion = detectSchemaVersion(selectedFile, format);

        console.log('\nRestore preview:');
        console.log(`- source: ${source}`);
        console.log(`- file: ${selectedFile}`);
        console.log(`- size: ${(backupStats.size / 1024).toFixed(1)} KiB`);
        console.log(`- timestamp: ${new Date(backupStats.mtime).toISOString()}`);
        console.log(`- format: ${format}`);
        console.log(`- schema version: ${schemaVersion ?? 'unknown'}`);

        if (args['dry-run']) {
          console.log('\n✅ Dry-run completed.');
          return;
        }

        const { enforceWipeGuard, resolveDatabasePath } = await import('@/db/wipe-guard');
        const dbPath = resolveDatabasePath();

        console.log(`- restore target: ${dbPath}`);
        console.warn(
          '⚠️  Stop the app server first. A running server keeps writing to the old file.'
        );
        enforceWipeGuard({ dbPath, action: 'overwrite', ...toWipeFlags(args) });

        if (!args['no-backup'] && existsSync(dbPath)) {
          const preRestorePath = resolve(
            args['backups-dir'] as string,
            `pre-restore-${timestampForFile()}.db`
          );
          await backupToPath(dbPath, preRestorePath);
        }

        restoreDatabase(selectedFile, format, dbPath);

        console.log(`\n✅ Restore completed from ${basename(selectedFile)} into ${dbPath}.`);
      },
    }),
    prune: defineCommand({
      meta: { name: 'prune', description: 'Prune old data from the database' },
      subCommands: {
        'audit-logs': defineCommand({
          meta: {
            name: 'audit-logs',
            description: 'Delete audit log entries older than the retention period',
          },
          args: {
            ...legacyTargetArgs,
            days: {
              type: 'string',
              description:
                'Retention period in days. Overrides AUDIT_LOG_RETENTION_DAYS env var (default: 30)',
            },
            'dry-run': {
              type: 'boolean',
              description: 'Preview deletions without executing',
              default: false,
            },
            force: {
              type: 'boolean',
              description: 'Skip confirmation prompt',
              default: false,
            },
          },
          async run({ args }) {
            const daysRaw =
              (args.days as string | undefined) ?? process.env.AUDIT_LOG_RETENTION_DAYS ?? '30';
            const days = parseInt(daysRaw, 10);

            if (!Number.isFinite(days) || days < 1) {
              console.error('❌ Retention period must be at least 1 day.');
              process.exit(1);
            }

            const cutoff = new Date();
            cutoff.setDate(cutoff.getDate() - days);

            const { db, auditLogs } = await import('@/db');
            const { lt, sql, inArray } = await import('drizzle-orm');

            const [countResult] = await (db as any)
              .select({ count: sql<number>`count(*)` })
              .from(auditLogs)
              .where(lt(auditLogs.created_at, cutoff));

            const count = Number(countResult?.count ?? 0);
            const entriesLabel = count === 1 ? 'entry' : 'entries';
            const daysLabel = days === 1 ? 'day' : 'days';

            console.log(
              `Found ${count} audit log ${entriesLabel} older than ${days} ${daysLabel} (before ${cutoff.toISOString()}).`
            );

            if (args['dry-run']) {
              console.log('\n✅ Dry-run completed. No entries were deleted.');
              return;
            }

            if (count === 0) {
              console.log('Nothing to prune.');
              return;
            }

            if (!args.force) {
              const readline = await import('readline');
              const rl = readline.createInterface({
                input: process.stdin,
                output: process.stdout,
              });
              const answer = await new Promise<string>((resolveAnswer) => {
                rl.question(
                  `Delete ${count} audit log ${entriesLabel}? Type "yes" or "y" to confirm: `,
                  (value) => {
                    rl.close();
                    resolveAnswer(value.trim().toLowerCase());
                  }
                );
              });

              if (answer !== 'yes' && answer !== 'y') {
                console.log('Aborted.');
                return;
              }
            }

            // Select IDs to delete (for batching if needed)
            const entriesToDelete = await (db as any)
              .select({ id: auditLogs.id })
              .from(auditLogs)
              .where(lt(auditLogs.created_at, cutoff));

            const ids = entriesToDelete.map((e: { id: string }) => e.id);

            if (ids.length === 0) {
              console.log('Nothing to prune.');
              return;
            }

            const BATCH_SIZE = 1000;
            let deleted = 0;

            for (let i = 0; i < ids.length; i += BATCH_SIZE) {
              const batch = ids.slice(i, i + BATCH_SIZE);
              const result = await (db as any)
                .delete(auditLogs)
                .where(inArray(auditLogs.id, batch));
              deleted += result?.changes ?? batch.length;
            }

            console.log(`✅ Pruned ${deleted} audit log ${deleted === 1 ? 'entry' : 'entries'}.`);
          },
        }),
      },
    }),
  },
});
