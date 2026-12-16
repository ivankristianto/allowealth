import { defineCommand, runMain } from 'citty';

function stripLegacyTarget(args: string[]): string[] {
  const remaining: string[] = [];

  // Consume the target value before citty can mistake it for a subcommand.
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--') return [...remaining, ...args.slice(index)];

    const target = /^(?:--target(?:=(.*))?|-t(.*))$/.exec(arg);
    if (!target) {
      remaining.push(arg);
      continue;
    }

    const attachedValue = target[1] ?? (target[2] || undefined);
    const value = attachedValue ?? args[++index];
    if (value !== 'sqlite') {
      process.stderr.write(`Error: Invalid target "${value ?? ''}". Only SQLite is supported.\n`);
      process.exit(1);
    }
  }

  return remaining;
}

const main = defineCommand({
  meta: {
    name: 'aw',
    description: 'Allowealth CLI — manage workspaces, database, deployments, and admin tasks',
  },
  subCommands: {
    acc: () => import('./commands/acc').then((m) => m.default),
    'account-categories': () => import('./commands/account-categories').then((m) => m.default),
    accounts: () => import('./commands/accounts').then((m) => m.default),
    admin: () => import('./commands/admin').then((m) => m.default),
    backfill: () => import('./commands/backfill').then((m) => m.default),
    bdg: () => import('./commands/bdg').then((m) => m.default),
    budgets: () => import('./commands/budgets').then((m) => m.default),
    categories: () => import('./commands/categories').then((m) => m.default),
    db: () => import('./commands/db').then((m) => m.default),
    demo: () => import('./commands/demo').then((m) => m.default),
    'design-tokens': () => import('./commands/design-tokens').then((m) => m.default),
    mcp: () => import('./commands/mcp').then((m) => m.default),
    recurring: () => import('./commands/recurring').then((m) => m.default),
    release: () => import('./commands/release').then((m) => m.default),
    transactions: () => import('./commands/transactions').then((m) => m.default),
    tx: () => import('./commands/tx').then((m) => m.default),
    'verify-release-image': () => import('./commands/verify-release-image').then((m) => m.default),
    workspace: () => import('./commands/workspace').then((m) => m.default),
  },
});

runMain(main, { rawArgs: stripLegacyTarget(process.argv.slice(2)) });
