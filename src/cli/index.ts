import { defineCommand, runMain } from 'citty';
import { legacyTargetArgs } from './lib/common-args';

function normalizeLegacyTarget(args: string[]): string[] {
  // A space-separated value between command names looks like a subcommand to Citty.
  for (let index = 0; index < args.length && args[index] !== '--'; index++) {
    if (args[index] !== '--target' && args[index] !== '-t') continue;
    const value = args[index + 1];
    if (value && !value.startsWith('-')) {
      args.splice(index, 2, `--target=${value}`);
    } else {
      args[index] = '--target=';
    }
  }
  return args;
}

const main = defineCommand({
  meta: {
    name: 'aw',
    description: 'Allowealth CLI — manage workspaces, database, deployments, and admin tasks',
  },
  args: legacyTargetArgs,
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

runMain(main, { rawArgs: normalizeLegacyTarget(process.argv.slice(2)) });
